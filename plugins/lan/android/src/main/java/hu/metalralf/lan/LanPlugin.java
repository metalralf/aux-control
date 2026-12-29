package hu.metalralf.lan;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.wifi.WifiManager;
import android.net.wifi.WifiNetworkSpecifier;
import android.os.Build;
import android.os.PatternMatcher;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Raw sockets for the local channel of the air conditioner.
 *
 * Every socket is bound to the Wi-Fi network: the hotspot of the unit has no internet, and
 * Android would otherwise route the traffic over mobile data.
 */
@CapacitorPlugin(
    name = "Lan",
    permissions = {
        @Permission(alias = "lan", strings = { "android.permission.ACCESS_LOCAL_NETWORK" }),
        @Permission(
            alias = "location",
            strings = { "android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION" }
        )
    }
)
public class LanPlugin extends Plugin {

    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final Map<Integer, Socket> sockets = new ConcurrentHashMap<>();
    private final AtomicInteger nextId = new AtomicInteger(1);
    private volatile Network apNetwork;
    private ConnectivityManager.NetworkCallback apCallback;

    private ConnectivityManager manager() {
        return (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        if (Build.VERSION.SDK_INT < 37 || getPermissionState("lan") == PermissionState.GRANTED) {
            call.resolve();
        } else {
            requestPermissionForAlias("lan", call, "prepared");
        }
    }

    @PermissionCallback
    private void prepared(PluginCall call) {
        if (getPermissionState("lan") == PermissionState.GRANTED) {
            call.resolve();
        } else {
            call.reject("local network permission denied", "PERMISSION");
        }
    }

    private Network wifi() {
        Network joined = apNetwork;
        if (joined != null) return joined;
        ConnectivityManager cm = manager();
        for (Network network : cm.getAllNetworks()) {
            NetworkCapabilities caps = cm.getNetworkCapabilities(network);
            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return network;
        }
        return null;
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject out = new JSObject();
        out.put("canJoin", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
        Network network = wifi();
        LinkProperties link = network == null ? null : manager().getLinkProperties(network);
        if (link != null) {
            for (LinkAddress address : link.getLinkAddresses()) {
                if (address.getAddress() instanceof Inet4Address) {
                    out.put("ip", address.getAddress().getHostAddress());
                    out.put("prefix", address.getPrefixLength());
                    break;
                }
            }
        }
        call.resolve(out);
    }

    /** The name of the current Wi-Fi. Without `ask` it stays silent when it may not know. */
    @PluginMethod
    public void ssid(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) {
            readSsid(call);
        } else if (call.getBoolean("ask", false)) {
            requestPermissionForAlias("location", call, "locationAnswered");
        } else {
            call.resolve(new JSObject());
        }
    }

    @PermissionCallback
    private void locationAnswered(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) {
            readSsid(call);
        } else {
            call.reject("precise location denied", "PERMISSION");
        }
    }

    @SuppressWarnings("deprecation")
    private void readSsid(PluginCall call) {
        WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        String name = wifi.getConnectionInfo().getSSID();
        JSObject out = new JSObject();
        // A readable name comes in quotes; anything else is hexadecimal or "<unknown ssid>".
        if (name != null && name.length() > 2 && name.startsWith("\"") && name.endsWith("\"")) {
            out.put("name", name.substring(1, name.length() - 1));
        }
        call.resolve(out);
    }

    /** Joins the open hotspot whose name starts with the prefix; the system asks the user. */
    @PluginMethod
    public void joinAp(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("not supported before Android 10", "UNSUPPORTED");
            return;
        }
        release();
        WifiNetworkSpecifier wanted = new WifiNetworkSpecifier.Builder()
            .setSsidPattern(new PatternMatcher(call.getString("prefix", "AC-"), PatternMatcher.PATTERN_PREFIX))
            .build();
        NetworkRequest request = new NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .setNetworkSpecifier(wanted)
            .build();
        AtomicBoolean answered = new AtomicBoolean();
        apCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                apNetwork = network;
                if (answered.compareAndSet(false, true)) call.resolve();
            }

            @Override
            public void onUnavailable() {
                if (answered.compareAndSet(false, true)) call.reject("hotspot not joined", "UNAVAILABLE");
            }

            @Override
            public void onLost(Network network) {
                if (network.equals(apNetwork)) apNetwork = null;
            }
        };
        try {
            manager().requestNetwork(request, apCallback, call.getInt("timeoutMs", 60000));
        } catch (RuntimeException err) {
            apCallback = null;
            if (answered.compareAndSet(false, true)) call.reject(String.valueOf(err.getMessage()));
        }
    }

    @PluginMethod
    public void leaveAp(PluginCall call) {
        release();
        call.resolve();
    }

    private synchronized void release() {
        apNetwork = null;
        if (apCallback != null) {
            try {
                manager().unregisterNetworkCallback(apCallback);
            } catch (IllegalArgumentException ignored) {
                // Already gone: the system drops a request that was not met.
            }
            apCallback = null;
        }
    }

    /** Sends one datagram to every host and collects what comes back. */
    @PluginMethod
    public void udp(PluginCall call) {
        pool.execute(() -> {
            JSArray replies = new JSArray();
            int failed = 0;
            try (DatagramSocket socket = new DatagramSocket()) {
                Network network = wifi();
                if (network != null) network.bindSocket(socket);
                socket.setBroadcast(true);
                byte[] data = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
                int port = call.getInt("port", 0);
                for (Object host : call.getArray("hosts", new JSArray()).toList()) {
                    try {
                        socket.send(new DatagramPacket(data, data.length, InetAddress.getByName((String) host), port));
                    } catch (IOException err) {
                        failed++;
                    }
                }
                long end = System.currentTimeMillis() + call.getInt("timeoutMs", 2000);
                boolean first = call.getBoolean("first", false);
                byte[] buffer = new byte[4096];
                while (true) {
                    long left = end - System.currentTimeMillis();
                    if (left <= 0) break;
                    socket.setSoTimeout((int) left);
                    DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                    try {
                        socket.receive(packet);
                    } catch (SocketTimeoutException done) {
                        break;
                    }
                    JSObject reply = new JSObject();
                    reply.put("host", packet.getAddress().getHostAddress());
                    reply.put("data", Base64.encodeToString(buffer, 0, packet.getLength(), Base64.NO_WRAP));
                    replies.put(reply);
                    if (first) break;
                }
                JSObject out = new JSObject();
                out.put("replies", replies);
                out.put("failed", failed);
                call.resolve(out);
            } catch (Exception err) {
                call.reject(String.valueOf(err.getMessage()));
            }
        });
    }

    @PluginMethod
    public void tcpOpen(PluginCall call) {
        pool.execute(() -> {
            Socket socket = new Socket();
            try {
                Network network = wifi();
                if (network != null) network.bindSocket(socket);
                InetSocketAddress target = new InetSocketAddress(
                    InetAddress.getByName(call.getString("host", "")),
                    call.getInt("port", 0)
                );
                socket.connect(target, call.getInt("timeoutMs", 4000));
                socket.setTcpNoDelay(true);
                int id = nextId.getAndIncrement();
                sockets.put(id, socket);
                call.resolve(new JSObject().put("id", id));
            } catch (Exception err) {
                quietly(socket);
                call.reject(String.valueOf(err.getMessage()));
            }
        });
    }

    @PluginMethod
    public void tcpWrite(PluginCall call) {
        pool.execute(() -> {
            Socket socket = sockets.get(call.getInt("id", 0));
            if (socket == null) {
                call.reject("connection closed");
                return;
            }
            try {
                socket.getOutputStream().write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
                socket.getOutputStream().flush();
                call.resolve();
            } catch (IOException err) {
                call.reject(String.valueOf(err.getMessage()));
            }
        });
    }

    /** What arrived within the timeout: empty data when nothing did. */
    @PluginMethod
    public void tcpRead(PluginCall call) {
        pool.execute(() -> {
            Socket socket = sockets.get(call.getInt("id", 0));
            JSObject out = new JSObject().put("data", "").put("closed", socket == null);
            if (socket == null) {
                call.resolve(out);
                return;
            }
            byte[] buffer = new byte[4096];
            try {
                socket.setSoTimeout(Math.max(1, call.getInt("timeoutMs", 3000)));
                int size = socket.getInputStream().read(buffer);
                if (size < 0) {
                    out.put("closed", true);
                } else {
                    out.put("data", Base64.encodeToString(Arrays.copyOf(buffer, size), Base64.NO_WRAP));
                }
            } catch (SocketTimeoutException ignored) {
                // Nothing arrived in time.
            } catch (IOException err) {
                out.put("closed", true);
            }
            call.resolve(out);
        });
    }

    @PluginMethod
    public void tcpClose(PluginCall call) {
        quietly(sockets.remove(call.getInt("id", 0)));
        call.resolve();
    }

    private static void quietly(Socket socket) {
        if (socket == null) return;
        try {
            socket.close();
        } catch (IOException ignored) {
            // Nothing to do about a socket that does not close.
        }
    }

    @Override
    protected void handleOnDestroy() {
        release();
        for (Socket socket : sockets.values()) quietly(socket);
        sockets.clear();
        pool.shutdownNow();
    }
}
