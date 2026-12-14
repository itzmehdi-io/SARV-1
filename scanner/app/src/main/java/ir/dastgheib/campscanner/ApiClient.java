package ir.dastgheib.campscanner;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Thin HTTP client for the camp site.
 *
 * Two things matter here and nothing else does: the admin session cookie has
 * to survive between calls, and every write has to carry an Origin header the
 * server will accept — the site rejects same-site mutations without it, and
 * that check is what stops another app from riding the admin's cookie.
 *
 * Work happens on a small pool so the camera preview never blocks.
 */
public final class ApiClient {

    public interface Callback {
        /** body is null when the server could not be reached at all. */
        void onResult(JSONObject body, int status, String error);
    }

    private static final ExecutorService IO = Executors.newFixedThreadPool(2);
    private static final int TIMEOUT_MS = 15_000;

    private static ApiClient instance;

    private final Prefs prefs;
    private String cookie = "";
    private String server = "";

    private ApiClient(Prefs prefs) {
        this.prefs = prefs;
        this.server = prefs.server();
        this.cookie = prefs.cookie();
    }

    public static synchronized ApiClient get(Prefs prefs) {
        if (instance == null) instance = new ApiClient(prefs);
        return instance;
    }

    public String server() {
        return server;
    }

    public String username() {
        return prefs.username();
    }

    public boolean hasSession() {
        return !cookie.isEmpty() && !server.isEmpty();
    }

    public void clearSession() {
        cookie = "";
        prefs.clear();
    }

    /** POST /login, keeping the session cookie the server sets. */
    public void login(String serverUrl, String username, String password, Callback cb) {
        final String base = normalise(serverUrl);
        IO.execute(() -> {
            try {
                // Do NOT follow the 302: it is the response that carries the
                // session cookie, and following it would leave us reading the
                // headers of the dashboard instead — no cookie, so the app
                // would report "wrong credentials" for a login that worked.
                HttpURLConnection conn = open(base + "/login", "POST", false);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                // /login runs the same same-site guard as every other write:
                // without a matching Origin it answers 403.
                conn.setRequestProperty("Origin", base);
                JSONObject body = new JSONObject()
                        .put("username", username)
                        .put("password", password);
                writeBody(conn, body);

                int status = conn.getResponseCode();
                String setCookie = conn.getHeaderField("Set-Cookie");
                conn.disconnect();

                if (status >= 300 && status < 400 && setCookie != null && !setCookie.isEmpty()) {
                    // 302 to the dashboard: the session was issued. Keep the
                    // whole `camp_sid=...` pair — the Cookie header needs the
                    // name too, not just the value.
                    String value = cookiePair(setCookie);
                    if (!value.isEmpty()) {
                        server = base;
                        cookie = value;
                        prefs.save(base, value, username);
                        cb.onResult(new JSONObject().put("ok", true), status, null);
                        return;
                    }
                }
                cb.onResult(null, status, "نام کاربری یا رمز عبور درست نیست");
            } catch (Exception e) {
                cb.onResult(null, 0, "اتصال به سایت برقرار نشد");
            }
        });
    }

    /** Reads the scanned card: who it is and what is next for today. */
    public void resolve(String token, Callback cb) {
        send(op("resolve", token, null, null), cb);
    }

    /** Records entry or exit for the scanned member. */
    public void punch(String token, String action, Callback cb) {
        send(op("punch", token, "action", action), cb);
    }

    private void send(JSONObject body, Callback cb) {
        if (body == null) {
            cb.onResult(null, 0, "خطای داخلی برنامه");
            return;
        }
        post("/api/admin/scan", body, cb);
    }

    /**
     * org.json declares {@code put} as throwing, so building the request body
     * needs its own guard rather than borrowing the caller's.
     */
    private static JSONObject op(String op, String token, String key, String value) {
        try {
            JSONObject body = new JSONObject().put("op", op).put("token", token);
            if (key != null) body.put(key, value);
            return body;
        } catch (Exception e) {
            return null;
        }
    }

    private void post(String path, JSONObject body, Callback cb) {
        final String base = server;
        final String session = cookie;
        IO.execute(() -> {
            if (base.isEmpty()) {
                cb.onResult(null, 401, "ابتدا وارد شوید");
                return;
            }
            try {
                HttpURLConnection conn = open(base + path, "POST", false);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                conn.setRequestProperty("Cookie", session);
                conn.setRequestProperty("Origin", base);
                writeBody(conn, body);

                int status = conn.getResponseCode();
                InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String text = read(stream);
                conn.disconnect();

                JSONObject json = text.isEmpty() ? new JSONObject() : new JSONObject(text);
                String error = json.optString("error", null);
                cb.onResult(json, status, status >= 400 ? error : null);
            } catch (Exception e) {
                cb.onResult(null, 0, "اتصال به سایت برقرار نشد");
            }
        });
    }

    private static HttpURLConnection open(String url, String method, boolean followRedirect)
            throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(TIMEOUT_MS);
        conn.setReadTimeout(TIMEOUT_MS);
        conn.setRequestMethod(method);
        // The login response is a 302 that carries the session cookie; following
        // it would hide the Set-Cookie header we need.
        conn.setInstanceFollowRedirects(followRedirect);
        return conn;
    }

    private static void writeBody(HttpURLConnection conn, JSONObject body) throws Exception {
        conn.setDoOutput(true);
        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        conn.setFixedLengthStreamingMode(bytes.length);
        try (OutputStream out = conn.getOutputStream()) {
            out.write(bytes);
        }
    }

    private static String read(InputStream stream) throws Exception {
        if (stream == null) return "";
        StringBuilder sb = new StringBuilder();
        BufferedReader reader = new BufferedReader(
                new InputStreamReader(stream, StandardCharsets.UTF_8));
        String line;
        while ((line = reader.readLine()) != null) sb.append(line);
        reader.close();
        return sb.toString().trim();
    }

    /**
     * Returns the first cookie as the {@code name=value} pair the Cookie
     * header actually needs. Sending only the value — which is what this used
     * to do — makes the server unable to find {@code camp_sid}, so every
     * authenticated call comes back 401 and the app bounces to the login
     * screen right after a successful login.
     */
    private static String cookiePair(String setCookie) {
        int semi = setCookie.indexOf(';');
        String pair = semi > 0 ? setCookie.substring(0, semi) : setCookie;
        return pair.trim();
    }

    private static String normalise(String url) {
        String value = url.trim();
        while (value.endsWith("/")) value = value.substring(0, value.length() - 1);
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "https://" + value;
        }
        return value;
    }
}
