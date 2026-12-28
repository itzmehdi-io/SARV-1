package ir.dastgheib.campscanner;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.animation.Animation;
import android.view.animation.AnimationUtils;
import android.widget.Button;
import android.widget.TextView;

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

/**
 * The scanner screen: camera fills the frame and never goes away.
 *
 * A read pauses the decoder, lifts the member sheet over the preview with the
 * one button that is next (entry or exit), and — once pressed — writes the
 * punch and drops back to scanning. There is no second screen and no list to
 * navigate, which is the whole point: an admin at the door does one gesture
 * per student.
 *
 * Every outcome has a resting place on this same screen — a denied camera
 * permission, a dropped connection and an unreadable card each get their own
 * block rather than a toast that vanishes before it is read.
 */
public class ScanActivity extends AppCompatActivity {

    private static final int CAMERA_REQUEST = 42;
    /** Stops the same card being read twice while it is still in frame. */
    private static final long COOLDOWN_MS = 900;
    /** How long the confirmation stays up before the camera takes over again. */
    private static final long CONFIRM_MS = 1500;

    private Prefs prefs;
    private ApiClient api;

    private DecoratedBarcodeView scanner;
    private TextView hintView;
    private View viewfinderBox;
    private View laserView;
    private Animation laserSweep;
    private View offlineStrip;
    private View permCard;
    private View backdrop;
    private View panel;
    private TextView userView;

    private TextView nameView;
    private TextView seatView;
    private TextView nidView;
    private TextView membershipView;
    private View membershipRow;
    private TextView statusView;
    private View statusBar;
    private View successBlock;
    private TextView messageView;
    private TextView autoCloseCaption;
    private View errorBlock;
    private TextView errorSub;
    private Button punchButton;
    private Button dismissButton;
    private View logoutButton;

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
        viewfinderBox = findViewById(R.id.viewfinder_box);
        laserView = findViewById(R.id.scan_laser);
        offlineStrip = findViewById(R.id.offline_strip);
        permCard = findViewById(R.id.perm_card);
        backdrop = findViewById(R.id.result_backdrop);
        panel = findViewById(R.id.result_panel);
        userView = findViewById(R.id.scan_user);
        nameView = findViewById(R.id.result_name);
        seatView = findViewById(R.id.result_seat);
        nidView = findViewById(R.id.result_nid);
        membershipView = findViewById(R.id.result_membership);
        membershipRow = findViewById(R.id.row_membership);
        statusView = findViewById(R.id.result_status);
        statusBar = findViewById(R.id.sheet_status_bar);
        successBlock = findViewById(R.id.success_block);
        messageView = findViewById(R.id.result_message);
        autoCloseCaption = findViewById(R.id.auto_close_caption);
        errorBlock = findViewById(R.id.error_block);
        errorSub = findViewById(R.id.error_sub);
        punchButton = findViewById(R.id.button_punch);
        dismissButton = findViewById(R.id.button_dismiss);
        logoutButton = findViewById(R.id.button_logout);

        userView.setText(getString(R.string.logged_in_as, api.username()));

        laserSweep = AnimationUtils.loadAnimation(this, R.anim.laser_sweep);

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

        findViewById(R.id.perm_open_settings).setOnClickListener(v ->
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        android.net.Uri.parse("package:" + getPackageName()))));
        findViewById(R.id.perm_retry).setOnClickListener(v -> recreate());

        // The preview resumes in onResume once the permission is granted.
        if (!hasCameraPermission()) {
            ActivityCompat.requestPermissions(this,
                    new String[]{Manifest.permission.CAMERA}, CAMERA_REQUEST);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!hasCameraPermission()) {
            permCard.setVisibility(View.VISIBLE);
            viewfinderBox.setVisibility(View.INVISIBLE);
            hintView.setVisibility(View.INVISIBLE);
            return;
        }
        permCard.setVisibility(View.GONE);
        viewfinderBox.setVisibility(View.VISIBLE);
        hintView.setVisibility(View.VISIBLE);
        refreshConnectivity();
        if (isOnline()) scanner.resume();
    }

    @Override
    protected void onPause() {
        scanner.pause();
        laserView.clearAnimation();
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != CAMERA_REQUEST) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            recreate();
        } else {
            permCard.setVisibility(View.VISIBLE);
            viewfinderBox.setVisibility(View.INVISIBLE);
            hintView.setVisibility(View.INVISIBLE);
        }
    }

    private boolean hasCameraPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED;
    }

    /**
     * The API hands back ASCII digits ("1234567800", "1405/10/30"). Rendered
     * inside an RTL line a run of Latin digits reads left-to-right and the
     * row looks foreign, so every figure the member sees is converted to
     * Persian numerals. Digits already Persian are left alone.
     */
    private static String fa(String value) {
        StringBuilder out = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            boolean digit = c >= '0' && c <= '9';
            out.append(digit ? (char) ('\u06F0' + (c - '0')) : c);
        }
        return out.toString();
    }

    /** Offline means the decoder stops and the strip explains why. */
    private boolean isOnline() {
        ConnectivityManager cm = (ConnectivityManager)
                getSystemService(CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        NetworkInfo info = cm.getActiveNetworkInfo();
        return info != null && info.isConnected();
    }

    private void refreshConnectivity() {
        boolean online = isOnline();
        offlineStrip.setVisibility(online ? View.GONE : View.VISIBLE);
        if (online) {
            hintView.setText(R.string.scan_hint);
            laserView.setVisibility(View.VISIBLE);
            laserView.startAnimation(laserSweep);
        } else {
            hintView.setText(R.string.scan_paused);
            laserView.clearAnimation();
            laserView.setVisibility(View.INVISIBLE);
        }
    }

    private void onScanned(String text) {
        if (resolving || punching || panel.getVisibility() == View.VISIBLE) return;
        if (!isOnline()) return;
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
                showErrorSheet(error != null ? error
                        : (body == null ? getString(R.string.err_network)
                        : getString(R.string.err_invalid_card)));
                return;
            }
            showInfoSheet(value, body);
        }));
    }

    /** Amber while pending, green once recorded, red when nothing was written. */
    private void setSheetTone(int colorRes, int chipBg, int chipText) {
        statusBar.setBackgroundColor(ContextCompat.getColor(this, colorRes));
        statusView.setBackgroundResource(chipBg);
        statusView.setTextColor(ContextCompat.getColor(this, chipText));
    }

    private void showInfoSheet(String scanned, JSONObject body) {
        token = scanned;
        JSONObject student = body.optJSONObject("student");
        JSONObject state = body.optJSONObject("state");
        if (student == null || state == null) {
            hintView.setVisibility(View.VISIBLE);
            return;
        }

        nameView.setText((student.optString("firstName", "") + " "
                + student.optString("lastName", "")).trim());

        int seat = student.optInt("seatNo", 0);
        seatView.setText(seat > 0 ? fa(String.valueOf(seat)) : "—");

        String nid = student.optString("nationalId", "");
        nidView.setText(nid.isEmpty() ? "—" : fa(nid));

        String until = student.optString("membershipEnd", "");
        membershipRow.setVisibility(until.isEmpty() ? View.GONE : View.VISIBLE);
        membershipView.setText(until.isEmpty() ? until : fa(until));

        // org.json turns a JSON null into the literal "null" when a fallback
        // is not supplied, so read the two fields explicitly.
        action = body.isNull("nextAction") ? null : body.optString("nextAction");
        actionLabel = body.isNull("nextLabel")
                ? getString(R.string.completed) : body.optString("nextLabel");
        // Pending approval: the member already recorded this action. The
        // sheet says «در انتظار تأیید مدیر» and offers the action; scanning
        // it approves the punch at the member's original time.
        boolean pending = body.optBoolean("pendingApproval", false)
                || !body.isNull("pendingAction")
                || !state.isNull("pendingAction");

        errorBlock.setVisibility(View.GONE);
        successBlock.setVisibility(View.GONE);
        autoCloseCaption.setVisibility(View.GONE);
        setSheetTone(R.color.amber, R.drawable.chip_amber, R.color.amber);

        if (action == null || action.isEmpty()) {
            action = null;
            punchButton.setEnabled(false);
            punchButton.setText(pending ? R.string.pending : R.string.completed);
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
        dismissButton.setText(R.string.action_close);

        showSheet();
    }

    /** The card could not be used: say so where the admin is already looking. */
    private void showErrorSheet(String message) {
        token = null;
        action = null;
        setSheetTone(R.color.danger, R.drawable.chip_danger, R.color.danger);
        statusView.setText(R.string.err_invalid_card);
        nameView.setVisibility(View.GONE);
        membershipRow.setVisibility(View.GONE);
        findViewById(R.id.result_seat).setVisibility(View.GONE);
        findViewById(R.id.result_nid).setVisibility(View.GONE);
        errorBlock.setVisibility(View.VISIBLE);
        errorSub.setText(message);
        successBlock.setVisibility(View.GONE);
        autoCloseCaption.setVisibility(View.GONE);
        punchButton.setVisibility(View.GONE);
        dismissButton.setText(R.string.action_close_retry);
        showSheet();
    }

    private void showSheet() {
        backdrop.setVisibility(View.VISIBLE);
        panel.setVisibility(View.VISIBLE);
        hintView.setVisibility(View.INVISIBLE);
        scanner.pause();
        laserView.clearAnimation();
    }

    private void punch() {
        if (token == null || action == null || action.isEmpty() || punching) return;
        punching = true;
        punchButton.setEnabled(false);
        punchButton.setText(R.string.working);
        successBlock.setVisibility(View.GONE);
        autoCloseCaption.setVisibility(View.GONE);
        errorBlock.setVisibility(View.GONE);

        api.punch(token, action, (body, status, error) -> runOnUiThread(() -> {
            punching = false;
            if (status == 401) {
                logout();
                return;
            }
            if (body == null || !body.optBoolean("ok", false)) {
                // Nothing was written, so the button comes back for a retry.
                setSheetTone(R.color.danger, R.drawable.chip_danger, R.color.danger);
                statusView.setText(R.string.err_invalid_card);
                errorBlock.setVisibility(View.VISIBLE);
                errorSub.setText(error != null ? error : getString(R.string.err_network));
                punchButton.setVisibility(View.GONE);
                dismissButton.setText(R.string.action_close_retry);
                return;
            }

            // The scanner is definitive: a scan registers/approves the punch
            // (including a member's pending self-punch, at its original
            // time), so the result is always shown as recorded.
            setSheetTone(R.color.success, R.drawable.chip_success, R.color.success);
            statusView.setText(R.string.completed);
            successBlock.setVisibility(View.VISIBLE);
            messageView.setText(body.optString("message", getString(R.string.completed)));
            autoCloseCaption.setVisibility(View.VISIBLE);
            punchButton.setVisibility(View.GONE);
            dismissButton.setText(R.string.action_next_scan);
            // Confirmation is up for a moment, then the camera is live again.
            panel.postDelayed(this::dismissPanel, CONFIRM_MS);
        }));
    }

    private void dismissPanel() {
        panel.removeCallbacks(this::dismissPanel);
        panel.setVisibility(View.GONE);
        backdrop.setVisibility(View.GONE);
        token = null;
        action = null;
        actionLabel = null;

        // Reset the sheet for the next card.
        nameView.setVisibility(View.VISIBLE);
        seatView.setVisibility(View.VISIBLE);
        nidView.setVisibility(View.VISIBLE);
        membershipRow.setVisibility(View.VISIBLE);
        punchButton.setVisibility(View.VISIBLE);
        errorBlock.setVisibility(View.GONE);
        successBlock.setVisibility(View.GONE);
        autoCloseCaption.setVisibility(View.GONE);
        messageView.setVisibility(View.VISIBLE);

        hintView.setVisibility(View.VISIBLE);
        refreshConnectivity();
        if (hasCameraPermission() && isOnline()) scanner.resume();
    }

    private void logout() {
        api.clearSession();
        startActivity(new Intent(this, LoginActivity.class));
        finish();
    }
}
