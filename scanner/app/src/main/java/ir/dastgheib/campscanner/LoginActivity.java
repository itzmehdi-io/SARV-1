package ir.dastgheib.campscanner;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

/**
 * Admin-only gate. Credentials are the site's own: the scanner is just another
 * client of /login, so whoever can log into the panel can log in here and
 * nobody else can.
 */
public class LoginActivity extends AppCompatActivity {

    private Prefs prefs;
    private ApiClient api;
    private EditText serverInput;
    private EditText usernameInput;
    private EditText passwordInput;
    private TextView errorView;
    private Button loginButton;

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
        errorView = findViewById(R.id.login_error);
        loginButton = findViewById(R.id.button_login);

        serverInput.setText(prefs.server().isEmpty()
                ? getString(R.string.hint_server) : prefs.server());
        usernameInput.setText(prefs.username());

        loginButton.setOnClickListener(v -> attemptLogin());
    }

    private void attemptLogin() {
        final String server = serverInput.getText().toString().trim();
        final String username = usernameInput.getText().toString().trim();
        final String password = passwordInput.getText().toString();

        if (server.isEmpty() || username.isEmpty() || password.isEmpty()) {
            showError(getString(R.string.err_fields));
            return;
        }

        errorView.setVisibility(View.GONE);
        loginButton.setEnabled(false);
        loginButton.setText(R.string.action_logging_in);

        api.login(server, username, password, (body, status, error) -> runOnUiThread(() -> {
            loginButton.setEnabled(true);
            loginButton.setText(R.string.action_login);
            if (body != null && body.optBoolean("ok", false)) {
                goScan();
            } else {
                showError(error != null ? error : getString(R.string.err_network));
            }
        }));
    }

    private void showError(String message) {
        errorView.setText(message);
        errorView.setVisibility(View.VISIBLE);
    }

    private void goScan() {
        startActivity(new Intent(this, ScanActivity.class));
        finish();
    }
}
