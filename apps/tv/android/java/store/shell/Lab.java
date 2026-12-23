package store.shell;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.Certificate;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.LinkedHashSet;
import java.util.Set;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * The connection to lab-tv, the server on the computer behind the TV. A page cannot make it itself: the server has
 * its own certificate, which no authority vouches for. The phone remembers that certificate when it pairs, and from
 * then on talks to nothing else.
 */
final class Lab {
    private static final int PORT = 7433;

    /** An HTTP status and its JSON; 0 when the lab could not be reached. */
    static final class Answer {
        final int code;
        final String body;

        Answer(int code, String body) {
            this.code = code;
            this.body = body;
        }

        String error() {
            try {
                return new JSONObject(body).optString("error", "Something went wrong");
            } catch (JSONException e) {
                return "Something went wrong";
            }
        }
    }

    private static final HostnameVerifier ANY_NAME = (host, session) -> true;   // the certificate itself is checked
    private static String factoryPin;
    private static SSLSocketFactory factory;
    private static volatile String works;       // the address that answered last
    private static volatile String pendingPin;  // the certificate seen when the code was asked for

    private Lab() {
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("lab", Context.MODE_PRIVATE);
    }

    static boolean paired(Context c) {
        return prefs(c).getString("key", null) != null;
    }

    static String host(Context c) {
        return prefs(c).getString("host", "lab.local");
    }

    static void forget(Context c) {
        prefs(c).edit().remove("key").remove("pin").remove("ip").apply();
        works = null;
    }

    /**
     * Does this app's traffic go into a VPN? Android sends it there per app, so this is false once the VPN leaves the
     * app out. Connecting a UDP socket sends nothing: it only picks the way out, and that has the tunnel's name.
     */
    static boolean vpn() {
        try (DatagramSocket s = new DatagramSocket()) {
            s.connect(InetAddress.getByAddress(new byte[]{1, 1, 1, 1}), 53);
            NetworkInterface way = NetworkInterface.getByInetAddress(s.getLocalAddress());
            return way != null && way.getName().matches("(tun|wg|ppp|ipsec|tap).*");
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    static Answer call(Context c, String path, String json) {
        SharedPreferences p = prefs(c);
        String key = p.getString("key", null), pin = p.getString("pin", null);
        if (key == null || pin == null) return failed("This phone is not paired with the TV");
        Set<String> hosts = new LinkedHashSet<>();
        if (works != null) hosts.add(works);
        String name = host(c), ip = p.getString("ip", null);
        if (ip != null && works == null && vpn()) hosts.add(ip);   // in a VPN, names like lab.local are not found
        hosts.add(name);
        if (ip != null) hosts.add(ip);
        boolean first = !name.equals(works);
        Answer a = send(hosts, path, json, pin, key, null);
        if (first && a.code == 200 && name.equals(works)) {   // found by name: note its address, which may have changed
            String now = address(name);
            if (now != null && !now.equals(ip)) p.edit().putString("ip", now).apply();
        }
        return a;
    }

    /** The IPv4 address of a name: the lab answers on nothing else, and may have an IPv6 one that comes first. */
    private static String address(String name) {
        try {
            for (InetAddress i : InetAddress.getAllByName(name)) if (i instanceof Inet4Address) return i.getHostAddress();
        } catch (IOException ignored) {
        }
        return null;
    }

    /** Open an address on the TV; what to tell the owner about it. */
    static String open(Context c, String url) {
        try {
            Answer a = call(c, "/open", new JSONObject().put("url", url).toString());
            return a.code == 200 ? "Opening on the TV" : a.error();
        } catch (JSONException e) {
            return "That link can't be sent";
        }
    }

    /** Ask for a code on the TV, and note which certificate answered. */
    static Answer pairStart(String host) {
        String[] seen = new String[1];
        pendingPin = null;
        Answer a = send(Set.of(host), "/pair/start", "{}", null, null, seen);
        if (a.code != 0) pendingPin = seen[0];
        return a;
    }

    static Answer pairFinish(Context c, String host, String code, String name) {
        String pin = pendingPin;
        if (pin == null) return failed("Ask for a code first");
        try {
            Answer a = send(Set.of(host), "/pair", new JSONObject().put("code", code).put("name", name).toString(), pin, null, null);
            if (a.code != 200) return a;
            prefs(c).edit().putString("host", host).putString("ip", address(host)).putString("pin", pin)
                    .putString("key", new JSONObject(a.body).getString("key")).apply();
            works = null;
            return new Answer(200, "{}");   // the key stays on this side
        } catch (JSONException e) {
            return failed("The lab gave an answer that makes no sense");
        }
    }

    private static Answer failed(String text) {
        return new Answer(0, "{\"error\":" + JSONObject.quote(text) + "}");
    }

    private static Answer send(Set<String> hosts, String path, String json, String pin, String key, String[] seen) {
        String why = "Can't reach the TV's computer. Is the phone on the home Wi-Fi?";
        for (String host : hosts) {
            HttpsURLConnection h = null;
            try {
                h = (HttpsURLConnection) new URL("https", host, PORT, path).openConnection();
                h.setSSLSocketFactory(factory(pin));
                h.setHostnameVerifier(ANY_NAME);
                h.setConnectTimeout(3000);
                h.setReadTimeout(12000);
                h.setUseCaches(false);
                h.setInstanceFollowRedirects(false);
                h.setRequestMethod("POST");
                h.setDoOutput(true);
                h.setRequestProperty("Content-Type", "application/json");
                if (key != null) h.setRequestProperty("Authorization", "Bearer " + key);
                h.connect();
            } catch (IOException | GeneralSecurityException | IllegalArgumentException e) {
                for (Throwable t = e; t != null; t = t.getCause())
                    if (t instanceof WrongLab) why = "Another computer answered instead of the paired one. If the lab was reinstalled, pair again.";
                if (h != null) h.disconnect();
                continue;   // nothing was sent yet: try its other address
            }
            try {
                h.getOutputStream().write(json.getBytes(StandardCharsets.UTF_8));
                int code = h.getResponseCode();
                if (seen != null) seen[0] = fingerprint(h.getServerCertificates()[0]);
                InputStream in = code < 400 ? h.getInputStream() : h.getErrorStream();
                String body = in == null ? "{}" : read(in);   // read to the end, so the connection is used again
                works = host;
                return new Answer(code, body);
            } catch (IOException | GeneralSecurityException e) {
                h.disconnect();
                return failed("The TV's computer did not answer");
            }
        }
        works = null;
        if (vpn()) return new Answer(0, "{\"vpn\":true,\"error\":\"The VPN hides the TV. Leave the TV app out of it (split tunneling).\"}");
        return failed(why);
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream i = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[4096];
            for (int n; (n = i.read(b)) > 0 && out.size() < 1 << 20; ) out.write(b, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static String fingerprint(Certificate c) throws GeneralSecurityException {
        StringBuilder s = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(c.getEncoded())) s.append(String.format("%02x", b));
        return s.toString();
    }

    private static final class WrongLab extends CertificateException {
    }

    /** One per certificate, so that connections are kept open and used again. Without a pin (pairing) any one is let in. */
    private static synchronized SSLSocketFactory factory(String pin) throws GeneralSecurityException {
        if (factory != null && pin != null && pin.equals(factoryPin)) return factory;
        SSLContext tls = SSLContext.getInstance("TLS");
        tls.init(null, new TrustManager[]{new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String type) throws CertificateException {
                throw new CertificateException();
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String type) throws CertificateException {
                try {
                    if (pin != null && !pin.equals(fingerprint(chain[0]))) throw new WrongLab();
                } catch (CertificateException e) {
                    throw e;
                } catch (GeneralSecurityException e) {
                    throw new CertificateException(e);
                }
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
            }
        }}, null);
        if (pin == null) return tls.getSocketFactory();
        factoryPin = pin;
        return factory = tls.getSocketFactory();
    }
}
