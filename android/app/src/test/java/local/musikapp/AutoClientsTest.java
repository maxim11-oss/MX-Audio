package local.musikapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class AutoClientsTest {

    private static final int OWN = 10_100;

    @Test
    public void autoSystemUndEigeneAppDuerfen() {
        assertTrue("mitgeliefert oder von Google unterschrieben", AutoClients.decide(10_200, OWN, true, false));
        assertTrue("eigene App", AutoClients.decide(OWN, OWN, false, false));
        assertTrue("Bluetooth im System", AutoClients.decide(1_002, OWN, false, false));
        assertTrue("System eines zweiten Nutzers", AutoClients.decide(1_001_000, OWN, false, false));
        assertTrue("Recht zur Mediensteuerung", AutoClients.decide(10_202, OWN, false, true));
    }

    @Test
    public void fremdeAppNicht() {
        assertFalse(AutoClients.decide(10_300, OWN, false, false));
        assertFalse(AutoClients.decide(1_010_300, OWN, false, false));
    }

    @Test
    public void schluesselSindVollstaendig() {
        int auto = 0;
        for (String[] known : AutoClients.KNOWN) {
            assertEquals(known[0], 32, AutoClients.bytes(known[1]).length);
            assertEquals(known[0], 64, known[1].length());
            if (known[0].equals("com.google.android.projection.gearhead")) auto++;
        }
        assertEquals(4, auto);
        assertEquals((byte) 0xfd, AutoClients.bytes("fd00")[0]);
    }
}
