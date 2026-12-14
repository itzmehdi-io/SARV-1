package ir.dastgheib.campscanner;

import android.content.Context;
import android.content.SharedPreferences;

/** Where the server address and the admin session cookie are kept. */
public final class Prefs {

    private static final String FILE = "camp_scanner";
    private static final String K_SERVER = "server";
    private static final String K_COOKIE = "cookie";
    private static final String K_USERNAME = "username";

    private final SharedPreferences sp;

    public Prefs(Context context) {
        this.sp = context.getApplicationContext()
                .getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    public String server() {
        return sp.getString(K_SERVER, "");
    }

    public String cookie() {
        return sp.getString(K_COOKIE, "");
    }

    public String username() {
        return sp.getString(K_USERNAME, "");
    }

    public void save(String server, String cookie, String username) {
        sp.edit().putString(K_SERVER, server).putString(K_COOKIE, cookie)
                .putString(K_USERNAME, username).apply();
    }

    public void clear() {
        sp.edit().clear().apply();
    }
}
