package ir.dastgheib.campscanner;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.google.zxing.BarcodeFormat;
import com.journeyapps.barcodescanner.BarcodeCallback;
import com.journeyapps.barcodescanner.BarcodeResult;
import com.journeyapps.barcodescanner.DecoratedBarcodeView;
import com.journeyapps.barcodescanner.DefaultDecoderFactory;

import org.json.JSONObject;

import java.util.Arrays;
import java.util.Collections;

/**
 * The scanner screen: camera fills the frame and never goes away.
 *
 * A read pauses the decoder, lifts the member panel over the preview with the
 * one button that is next (entry or exit), and — once pressed — writes the
 * punch and drops back to scanning. There is no second screen and no list to
 * navigate, which is the whole point: an admin at the door does one gesture
 * per student.
 */
public class ScanActivity extends AppCompatActivity {

    private static final int CAMERA_REQUEST = 42;
    /** Stops the same card being read twice while it is still in frame. */
    private static final long COOLDOWN_MS = 900;
    /** How long the confirmation stays up before the camera takes over again. */
    private static final long CONFIRM_MS = 1400;

    private Prefs prefs;
    private ApiClient api;

    private DecoratedBarcodeView scanner;
    private TextView hintView;
    private View panel;
    private TextView userView;
    private TextView nameView;
    private TextView metaView;
    private TextView statusView;
    private TextView messageView;
    private Button punchButton;
    private Button dismissButton;
    private Button logoutButton;

    private String token;
    private String action;
    private String actionLabel;
    private long lastReadAt;
    private boolean resolving;
    private boolean punching;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_scan);

        prefs = new Prefs(this);
        api = ApiClient.get(prefs);

        scanner = findViewById(R.id.barcode_view);
        hintView = findViewById(R.id.scan_hint);
        panel = findViewById(R.id.result_panel);
        userView = findViewById(R.id.scan_user);
        nameView = findViewById(R.id.result_name);
        metaView = findViewById(R.id.result_meta);
        statusView = findViewById(R.id.result_status);
        messageView = findViewById(R.id.result_message);
        punchButton = findViewById(R.id.button_punch);
        dismissButton = findViewById(R.id.button_dismiss);
        logoutButton = findViewById(R.id.button_logout);

        userView.setText(getString(R.string.logged_in_as, api.username()));

        // Cards are Code128; QR is allowed so the same app keeps working if the
        // card design ever changes. A short list keeps the decode loop cheap
        // on old phones.
        scanner.setDecoderFactory(new DefaultDecoderFactory(
                Arrays.asList(BarcodeFormat.CODE_128, BarcodeFormat.CODE_39,
                        BarcodeFormat.QR_CODE)));
        scanner.decodeContinuous(new BarcodeCallback() {
            @Override
            public void barcodeResult(BarcodeResult result) {
                if (result == null) return;
                runOnUiThread(() -> onScanned(result.getText()));
            }
        });
        scanner.setStatusText("");

        punchButton.setOnClickListener(v -> punch());
        dismissButton.setOnClickListener(v -> dismissPanel());
        logoutButton.setOnClickListener(v -> logout());

        if (hasCameraPermission()) {
            // preview resumes in onResume
        } else {
            ActivityCompat.requestPermissions(this,
                    new String[]{Manifest.permission.CAMERA}, CAMERA_REQUEST);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (hasCameraPermission()) scanner.resume();
    }

    @Override
    protected void onPause() {
        scanner.pause();
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != CAMERA_REQUEST) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            scanner.resume();
        } else {
            hintView.setText(R.string.err_camera_permission);
            Toast.makeText(this, R.string.err_camera_permission, Toast.LENGTH_LONG).show();
        }
    }

    private boolean hasCameraPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED;
    }

    private void onScanned(String text) {
        if (resolving || punching || panel.getVisibility() == View.VISIBLE) return;
        long now = System.currentTimeMillis();
        if (now - lastReadAt < COOLDOWN_MS) return;
        lastReadAt = now;

        final String value = text == null ? "" : text.trim();
        if (value.isEmpty()) return;

        resolving = true;
        hintView.setVisibility(View.INVISIBLE);
        api.resolve(value, (body, status, error) -> runOnUiThread(() -> {
            resolving = false;
            if (status == 401) {
                logout();
                return;
            }
            if (body == null || !body.optBoolean("ok", false)) {
                Toast.makeText(this,
                        error != null ? error : getString(R.string.err_invalid_card),
                        Toast.LENGTH_SHORT).show();
                hintView.setVisibility(View.VISIBLE);
                return;
            }
            showPanel(value, body);
        }));
    }

    private void showPanel(String scanned, JSONObject body) {
        token = scanned;
        JSONObject student = body.optJSONObject("student");
        JSONObject state = body.optJSONObject("state");
        if (student == null || state == null) {
            hintView.setVisibility(View.VISIBLE);
            return;
        }

        String first = student.optString("firstName", "");
        String last = student.optString("lastName", "");
        nameView.setText((first + " " + last).trim());

        int seat = student.optInt("seatNo", 0);
        String meta = seat > 0 ? getString(R.string.label_seat, seat) : "";
        String until = student.optString("membershipEnd", "");
        if (!until.isEmpty()) {
            meta = meta.isEmpty()
                    ? getString(R.string.label_membership, until)
                    : meta + "  ·  " + getString(R.string.label_membership, until);
        }
        metaView.setText(meta);

        // org.json turns a JSON null into the literal "null" when a fallback
        // is not supplied, so read the two fields explicitly.
        action = body.isNull("nextAction") ? null : body.optString("nextAction");
        actionLabel = body.isNull("nextLabel")
                ? getString(R.string.completed) : body.optString("nextLabel");
        boolean pending = !body.isNull("pendingAction");

        if (action == null || action.isEmpty()) {
            action = null;
            punchButton.setEnabled(false);
            punchButton.setText(R.string.completed);
            statusView.setText(pending ? R.string.pending : R.string.completed);
        } else {
            punchButton.setEnabled(true);
            punchButton.setText(actionLabel);
            // A ternary cannot mix a resource id with a String, so this is an
            // if rather than a compact expression.
            if (pending) {
                statusView.setText(R.string.pending);
            } else {
                statusView.setText(actionLabel);
            }
        }

        messageView.setVisibility(View.GONE);
        panel.setVisibility(View.VISIBLE);
    }

    private void punch() {
        if (token == null || action == null || action.isEmpty() || punching) return;
        punching = true;
        punchButton.setEnabled(false);
        punchButton.setText(R.string.working);
        messageView.setVisibility(View.GONE);

        api.punch(token, action, (body, status, error) -> runOnUiThread(() -> {
            punching = false;
            if (status == 401) {
                logout();
                return;
            }
            if (body == null || !body.optBoolean("ok", false)) {
                messageView.setText(error != null ? error : getString(R.string.err_network));
                messageView.setTextColor(getResources().getColor(R.color.danger));
                messageView.setVisibility(View.VISIBLE);
                punchButton.setEnabled(true);
                punchButton.setText(actionLabel);
                return;
            }

            messageView.setText(body.optString("message", ""));
            messageView.setTextColor(getResources().getColor(R.color.success));
            messageView.setVisibility(View.VISIBLE);
            punchButton.setText(R.string.completed);
            // Confirmation is up for a moment, then the camera is live again.
            panel.postDelayed(this::dismissPanel, CONFIRM_MS);
        }));
    }

    private void dismissPanel() {
        panel.setVisibility(View.GONE);
        token = null;
        action = null;
        actionLabel = null;
        hintView.setVisibility(View.VISIBLE);
        if (hasCameraPermission()) scanner.resume();
    }

    private void logout() {
        api.clearSession();
        startActivity(new Intent(this, LoginActivity.class));
        finish();
    }
}
