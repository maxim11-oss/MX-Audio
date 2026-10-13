// Läuft beim Bauen des Installers, nachdem electron-builder Symbol und Versionsangaben in die Musikapp.exe
// geschrieben hat: Unterschreibt das Programm bei castLabs (VMP). Ohne diese Unterschrift gibt Spotify keine
// Musik an das Programm heraus; alles andere liefe trotzdem.
// Einmal vorher: python -m pip install castlabs-evs, dann python -m castlabs_evs.account signup (kostenlos).
// Die Anmeldung läuft etwa monatlich ab: python -m castlabs_evs.account reauth
// Ohne Unterschrift bauen (Spotify spielt dann im Installer nicht): MUSIKAPP_NO_VMP=1
const { spawnSync } = require('child_process');

exports.default = async function vmpSign(context) {
  if (context.electronPlatformName !== 'win32') return;
  if (process.env.MUSIKAPP_NO_VMP) {
    console.warn('  • VMP-Unterschrift übersprungen (MUSIKAPP_NO_VMP): Spotify spielt in diesem Installer nicht.');
    return;
  }
  const result = spawnSync('python', ['-m', 'castlabs_evs.vmp', '--no-ask', 'sign-pkg', context.appOutDir], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(
      'Die VMP-Unterschrift von castLabs hat nicht geklappt. Anmeldung prüfen (python -m castlabs_evs.account reauth) ' +
        'oder mit MUSIKAPP_NO_VMP=1 ohne Unterschrift bauen; dann spielt Spotify im Installer nicht.'
    );
  }
};
