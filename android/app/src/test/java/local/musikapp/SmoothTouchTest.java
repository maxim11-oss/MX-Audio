package local.musikapp;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class SmoothTouchTest {
    @Test
    public void nimmtDieHoechsteBildrateDerselbenAufloesung() {
        int[] widths = { 1080, 1080, 1080, 720 };
        int[] heights = { 2400, 2400, 2400, 1600 };
        assertEquals(120f, SmoothTouch.fastest(1080, 2400, widths, heights, new float[] { 60f, 120.00001f, 90f, 144f }), 0.01f);
    }

    @Test
    public void laesstAndroidEntscheidenWennEsNurSechzigGibt() {
        assertEquals(0f, SmoothTouch.fastest(1080, 2400, new int[] { 1080 }, new int[] { 2400 }, new float[] { 60.000004f }), 0f);
        assertEquals(0f, SmoothTouch.fastest(1080, 2400, new int[0], new int[0], new float[0]), 0f);
    }
}
