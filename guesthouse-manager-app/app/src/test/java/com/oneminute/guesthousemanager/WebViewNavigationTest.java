package com.oneminute.guesthousemanager;
import org.junit.Test;
import static org.junit.Assert.*;

public class WebViewNavigationTest {
    private static final String PAGE = "https://omgworks24.com/messages.html";
    @Test public void rewrittenTabAndBotFragmentCompleteTheOriginalDocument() {
        assertTrue(WebViewNavigation.acceptsCompletion(PAGE, PAGE+"?tab=staff#bot", PAGE+"?tab=staff#bot"));
        assertTrue(WebViewNavigation.acceptsCompletion(PAGE+"#bot", PAGE+"?tab=staff#bot", PAGE+"?tab=staff#bot"));
        assertTrue(WebViewNavigation.acceptsCompletion(PAGE, PAGE, PAGE+"?tab=staff"));
    }
    @Test public void staleOtherNavigationCannotCompleteTheCurrentPage() {
        assertFalse(WebViewNavigation.acceptsCompletion(PAGE, "https://omgworks24.com/app.html", PAGE));
        assertFalse(WebViewNavigation.acceptsCompletion(PAGE+"?tab=reports", PAGE+"?tab=staff", PAGE+"?tab=reports"));
        assertFalse(WebViewNavigation.acceptsCompletion(PAGE, PAGE, "https://omgworks24.com/app.html"));
        assertFalse(WebViewNavigation.acceptsCompletion(PAGE, "https://example.test/messages.html", PAGE));
        assertFalse(WebViewNavigation.sameDocument(PAGE, "http://omgworks24.com/messages.html"));
    }
    @Test public void diagnosticsNeverContainQueryOrFragmentData() {
        assertEquals("messages.html", WebViewNavigation.safePage(PAGE+"?token=secret&guest=private#pin=1234"));
        assertEquals("OMS 페이지", WebViewNavigation.safePage("https://omgworks24.com/private-guest-name"));
        assertEquals("OMS 페이지", WebViewNavigation.safePage("not a url"));
        assertFalse(WebViewNavigation.trusted("https://omgworks24.com.evil.test/messages.html"));
        assertFalse(WebViewNavigation.trusted("https://omgworks24.com:444/messages.html"));
    }
}
