package com.oneminute.guesthousemanager;

import java.net.URI;
import java.util.Objects;

/** URL identity for page recovery only; never used for account authorization. */
final class WebViewNavigation {
    private static URI uri(String value) {
        try { return value == null ? null : new URI(value); }
        catch (Exception ignored) { return null; }
    }
    static boolean trusted(String value) {
        URI u = uri(value);
        if (u == null || !"https".equalsIgnoreCase(u.getScheme()) || u.getUserInfo() != null
                || (u.getPort() != -1 && u.getPort() != 443)) return false;
        String host = u.getHost();
        return "omgworks24.com".equalsIgnoreCase(host) || "www.omgworks24.com".equalsIgnoreCase(host)
                || ("omgseoul.github.io".equalsIgnoreCase(host) && path(u).startsWith("/oneminute/"));
    }
    private static String path(URI u) {
        return u.getRawPath() == null || u.getRawPath().isEmpty() ? "/" : u.getRawPath();
    }
    static boolean sameDocument(String first, String second) {
        if (!trusted(first) || !trusted(second)) return false;
        URI a = uri(first), b = uri(second);
        return a.getHost().equalsIgnoreCase(b.getHost()) && path(a).equals(path(b));
    }
    private static boolean sameLocation(String first, String second) {
        return sameDocument(first, second) && Objects.equals(uri(first).getRawQuery(), uri(second).getRawQuery());
    }
    static boolean acceptsCompletion(String target, String callback, String current) {
        // replaceState/pushState can change query/fragment without loading a new document.
        // Reject callbacks from a different page or an older query navigation.
        return sameDocument(target, callback) && sameDocument(target, current)
                && (sameLocation(target, callback) || sameLocation(current, callback));
    }
    static String safePage(String value) {
        URI u = uri(value);
        if (!trusted(value)) return "OMS 페이지";
        String p = path(u), name = p.substring(p.lastIndexOf('/') + 1);
        return name.matches("[A-Za-z0-9_-]+\\.html") ? name : "OMS 페이지";
    }
}
