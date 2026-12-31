package local.musikapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class ConnectDirectTest {

    private static final String URL = "https://musik.example/musikapp-social/devices/geraet-0001/cmd";

    @Test
    public void adressen() {
        assertEquals("geraet-0001", ConnectDirect.deviceOf(URL));
        assertEquals("https://musik.example/musikapp-social/devices", ConnectDirect.listOf(URL));
        assertNull(ConnectDirect.deviceOf(null));
        assertNull(ConnectDirect.deviceOf("https://musik.example/devices/geraet-0001"));
        assertNull(ConnectDirect.deviceOf("https://musik.example/cmd"));
    }

    @Test
    public void knoepfeWerdenBefehle() {
        assertEquals("{\"name\":\"pause\"}", ConnectDirect.commandOf("pause", Double.NaN));
        assertEquals("{\"name\":\"next\"}", ConnectDirect.commandOf("nexttrack", Double.NaN));
        assertEquals("{\"name\":\"previous\"}", ConnectDirect.commandOf("previoustrack", Double.NaN));
        assertEquals("{\"name\":\"seek\",\"arg\":12.500}", ConnectDirect.commandOf("seekto", 12.5));
        assertNull(ConnectDirect.commandOf("seekto", Double.NaN));
        assertNull(ConnectDirect.commandOf("stop", Double.NaN));
    }
}
