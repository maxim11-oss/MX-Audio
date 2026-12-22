package local.musikapp;

import com.getcapacitor.PluginCall;

/**
 * Ganze Zahlen aus dem Web. PluginCall.getLong nimmt nur Werte vom Typ Long; was in 32 Bit passt, kommt aber als
 * Integer an und fiel still auf den Vorgabewert zurück (Stelle im Titel, Dauer, Leseposition in Dateien).
 */
final class Zahl {

    private Zahl() {}

    static long ganz(PluginCall call, String name, long fallback) {
        return ganz(call.getData().opt(name), fallback);
    }

    static long ganz(Object value, long fallback) {
        return value instanceof Number ? ((Number) value).longValue() : fallback;
    }
}
