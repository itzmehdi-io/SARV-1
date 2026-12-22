package ir.dastgheib.campscanner;

import android.content.Intent;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

/**
 * Admin-only gate. Credentials are the site's own: the scanner is just another
 * client of /login, so whoever can log into the panel can log in here and
 * nobody else can.
 *
 * Three failure modes are told apart because they need different answers:
 * an empty field points at the field itself, a rejected password shows the
 * server's message inline, and a dead connection raises the network banner
 * (the form is then left filled so a retry is one tap).
 */
public class LoginActivity extends AppCompatActivity {

    private Prefs prefs;
    private ApiClient api;

    private EditText serverInput;
    private EditText usernameInput;
    private EditText passwordInput;
    private TextView usernameError;
    private TextView passwordError;
    private TextView generalError;
    private View netError;
    private LinearLayout loginButton;
    private TextView loginLabel;
    private ProgressBar loginProgress;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_login);

        prefs = new Prefs(this);
        api = ApiClient.get(prefs);

        // A session that is still on the device goes straight to the scanner.
        if (api.hasSession()) {
            goScan();
            return;
        }

        serverInput = findViewById(R.id.input_server);
        usernameInput = findViewById(R.id.input_username);
        passwordInput = findViewById(R.id.input_password);
        usernameError = findViewById(R.id.err_username);
        passwordError = findViewById(R.id.err_password);
        generalError = findViewById(R.id.login_error);
        netError = findViewById(R.id.net_error);
        loginButton = findViewById(R.id.button_login);
        loginLabel = findViewById(R.id.login_label);
        loginProgress = findViewById(R.id.login_progress);

        serverInput.setText(prefs.server().isEmpty()
                ? getString(R.string.hint_server) : prefs.server());
        usernameInput.setText(prefs.username());

        loginButton.setOnClickListener(v -> attemptLogin());
        bindPasswordToggle();
    }

    private void bindPasswordToggle() {
        ImageView toggle = findViewById(R.id.toggle_password);
        toggle.setOnClickListener(v -> {
            int selection = passwordInput.getSelectionEnd();
            // Comparing against TYPE_TEXT_VARIATION_VISIBLE_PASSWORD alone is
            // wrong: textPassword (0x81) already overlaps it (0x90), so the
            // mask is what actually tells the two apart.
            int variation = passwordInput.getInputType()
                    & InputType.TYPE_MASK_VARIATION;
            if (variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD) {
                passwordInput.setInputType(InputType.TYPE_CLASS_TEXT
                        | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            } else {
                passwordInput.setInputType(InputType.TYPE_CLASS_TEXT
                        | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
            }
            passwordInput.setSelection(selection);
        });
    }

    private void attemptLogin() {
        final String server = serverInput.getText().toString().trim();
        final String username = usernameInput.getText().toString().trim();
        final String password = passwordInput.getText().toString();

        // Each empty field reports itself; one summary line would make the
        // admin hunt for which field was meant.
        boolean emptyUsername = username.isEmpty();
        boolean emptyPassword = password.isEmpty();
        usernameError.setVisibility(emptyUsername ? View.VISIBLE : View.GONE);
        passwordError.setVisibility(emptyPassword ? View.VISIBLE : View.GONE);
        usernameInput.setBackgroundResource(emptyUsername
                ? R.drawable.field_bg_error : R.drawable.field_bg);
        passwordInput.setBackgroundResource(emptyPassword
                ? R.drawable.field_bg_error : R.drawable.field_bg);
        if (emptyUsername || emptyPassword) return;

        clearErrors();
        setLoading(true);

        api.login(server, username, password, (body, status, error) -> runOnUiThread(() -> {
            setLoading(false);
            if (body != null && body.optBoolean("ok", false)) {
                goScan();
                return;
            }
            // status 0 means the request never completed — no route, no DNS,
            // no network. Anything else that came back without a session is
            // the server answering "no": credentials, not connectivity, and
            // telling an admin their internet is broken when the password is
            // wrong sends them looking in the wrong place.
            if (status == 0) {
                netError.setVisibility(View.VISIBLE);
                return;
            }
            generalError.setText(error != null ? error : getString(R.string.err_fields));
            generalError.setVisibility(View.VISIBLE);
        }));
    }

    private void setLoading(boolean loading) {
        loginButton.setEnabled(!loading);
        loginProgress.setVisibility(loading ? View.VISIBLE : View.GONE);
        loginLabel.setText(loading ? R.string.action_logging_in : R.string.action_login);
    }

    private void clearErrors() {
        netError.setVisibility(View.GONE);
        generalError.setVisibility(View.GONE);
        usernameError.setVisibility(View.GONE);
        passwordError.setVisibility(View.GONE);
        usernameInput.setBackgroundResource(R.drawable.field_bg);
        passwordInput.setBackgroundResource(R.drawable.field_bg);
    }

    private void goScan() {
        startActivity(new Intent(this, ScanActivity.class));
        finish();
    }
}
