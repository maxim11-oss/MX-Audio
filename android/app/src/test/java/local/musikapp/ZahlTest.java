package local.musikapp;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class ZahlTest {

    @Test
    public void kleineGanzeZahlenKommenAlsInteger() {
        // So liefert org.json 1048576 aus dem Web; getLong gab dafür den Vorgabewert zurück
        assertEquals(1_048_576L, Zahl.ganz((Object) Integer.valueOf(1_048_576), 0));
        assertEquals(240_000L, Zahl.ganz((Object) Double.valueOf(240_000), 0));
        assertEquals(5_000_000_000L, Zahl.ganz((Object) Long.valueOf(5_000_000_000L), 0));
    }

    @Test
    public void ohneZahlGiltDerVorgabewert() {
        assertEquals(7L, Zahl.ganz((Object) null, 7));
        assertEquals(7L, Zahl.ganz((Object) "12", 7));
    }
}
