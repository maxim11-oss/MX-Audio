// Aufräumen der Oberflächentests: Nach dem Lauf, einem Abbruch (Strg+C, timeout, kill -9) oder einer Endlosschleife soll
// kein Chromium, kein Vite und kein Server übrig bleiben. Der Testprozess kann das nicht selbst, wenn er hart beendet wird
// oder hängt; darum läuft neben ihm ein kleiner Wächter (diese Datei, eigener Prozess).
//
// Alles, was der Testprozess startet, erbt die Umgebungsvariable MX_UI_RUN mit einer Kennung nur für diesen Lauf. Der
// Wächter beendet ausschließlich Prozesse mit genau dieser Kennung oder dem Profilordner dieses Laufs (über /proc, also nur
// unter Linux; anderswo bleibt es beim normalen Beenden durch den Test), nie fremde. Er greift ein, wenn
//  - der Testprozess endet, egal wie (die Leitung zu ihm reißt),
//  - der Testlauf (node --test) oder das npm darüber weg ist, der Testprozess aber noch läuft,
//  - der Testprozess STUCK_S Sekunden kein Lebenszeichen gibt (Endlosschleife).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const BEAT_MS = 1000;
const STUCK_S = Number(process.env.MX_UI_STUCK_S) || 90;

// ── Im Testprozess ──
let watcher = null;

// Vor dem ersten gestarteten Prozess aufrufen; mehrfach schadet nicht
export function guardProcesses() {
  if (watcher) return;
  const run = `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const env = { ...process.env };
  delete env.MX_UI_RUN;
  process.env.MX_UI_RUN = run;
  watcher = spawn(process.execPath, [SELF, 'watch', String(process.pid), run], { stdio: ['pipe', 'ignore', 'ignore'], detached: true, env });
  // Der Wächter hält den Testprozess nicht am Leben
  watcher.unref();
  watcher.stdin.unref();
  watcher.stdin.on('error', () => {});
  watcher.on('error', () => {});
  setInterval(() => watcher.stdin.write('.\n'), BEAT_MS).unref();
}

// Ordner oder Datei, die nach dem Lauf weg sein soll, auch nach einem Abbruch
export function removeLater(file) {
  guardProcesses();
  watcher.stdin.write(`${path.resolve(file)}\n`);
}

export function remove(file) {
  // Chromium legt neben sein Profil noch einen Ordner mit Socket in den Temp-Ordner; hart beendet lässt es ihn liegen
  try {
    const socketDir = path.dirname(fs.readlinkSync(path.join(file, 'SingletonSocket')));
    if (path.basename(socketDir).startsWith('org.chromium.Chromium.')) fs.rmSync(socketDir, { recursive: true, force: true });
  } catch {
    // kein Chromium-Profil
  }
  fs.rmSync(file, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

// Einen selbst gestarteten Prozess samt Kindern beenden und warten, bis er weg ist. group: mit detached gestartet
export async function endProcess(child, { group = false, signal = 'SIGTERM', graceMs = 3000 } = {}) {
  if (!child.pid) return;
  const over = () => child.exitCode !== null || child.signalCode !== null;
  const kill = (sig) => {
    try {
      if (group && process.platform !== 'win32') process.kill(-child.pid, sig);
      else if (!over()) child.kill(sig);
    } catch {
      // schon weg
    }
  };
  const gone = over() ? Promise.resolve() : new Promise((resolve) => child.once('exit', resolve));
  kill(signal);
  const timer = setTimeout(() => kill('SIGKILL'), graceMs);
  await gone;
  clearTimeout(timer);
}

// ── Im Wächter ──
const stat = (pid) => {
  try {
    // Der Name in Klammern darf Leerzeichen und Klammern enthalten
    const line = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return { name: line.slice(line.indexOf('(') + 1, line.lastIndexOf(')')), parent: Number(line.slice(line.lastIndexOf(')') + 2).split(' ')[1]) };
  } catch {
    return null;
  }
};

// Alle Prozesse dieses Laufs: mit seiner Kennung, oder (Chromium überschreibt seine Umgebung) mit einem seiner Ordner im
// Aufruf, dazu die Kinder von beiden
export function processesOf(run, files = []) {
  const mark = `MX_UI_RUN=${run}`;
  let pids;
  try {
    pids = fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name)).map(Number);
  } catch {
    return [];
  }
  const parents = new Map(pids.map((pid) => [pid, stat(pid)?.parent]));
  const ours = new Set(pids.filter((pid) => {
    try {
      const line = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      if (files.some((file) => line.includes(`--user-data-dir=${file}`))) return true;
      return fs.readFileSync(`/proc/${pid}/environ`, 'latin1').split('\0').includes(mark);
    } catch {
      return false;
    }
  }));
  for (let size = -1; size !== ours.size; ) {
    size = ours.size;
    for (const [pid, parent] of parents) if (ours.has(parent)) ours.add(pid);
  }
  ours.delete(process.pid);
  return [...ours];
}

const kill = (pid) => {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // schon weg
  }
};

function watch(parent, run) {
  const files = [];
  let silent = 0;
  let rest = '';
  let ended = false;
  // Wer über dem Testprozess steht: node --test und das npm, das ihn gestartet hat. Ohne node --test (Messskripte) zählt nur
  // der Testprozess selbst, ein Skript darf seine Shell überleben
  const chain = [];
  if (process.env.NODE_TEST_CONTEXT && fs.existsSync('/proc/self/stat')) {
    for (let pid = parent; chain.length < 4; ) {
      const above = stat(pid)?.parent;
      if (!above || above === 1) break;
      if (chain.length && !/^(npm|sh$|node)/.test(stat(above)?.name || '')) break;
      chain.push([pid, above]);
      pid = above;
    }
  }
  const orphaned = () => chain.some(([pid, above]) => stat(pid)?.parent !== above);
  const finish = async (withParent) => {
    if (ended) return;
    ended = true;
    if (withParent) kill(parent);
    // Mehrmals: Was gerade noch startet, kommt beim nächsten Mal dran
    for (let i = 0, clean = 0; i < 50 && clean < 2; i++) {
      const left = processesOf(run, files);
      left.forEach(kill);
      clean = left.length ? 0 : clean + 1;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    // Zweimal: Ein sterbender Prozess schreibt manchmal noch etwas hinein
    for (let i = 0; i < 2; i++) {
      for (const file of files) {
        try {
          remove(file);
        } catch {
          // beim nächsten Mal, sonst räumt das System beim Neustart auf
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    process.exit(0);
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (text) => {
    silent = 0;
    const lines = (rest + text).split('\n');
    rest = lines.pop();
    files.push(...lines.filter((line) => path.isAbsolute(line)));
  });
  process.stdin.on('end', () => finish(false));
  process.stdin.on('error', () => finish(false));
  // Eigene Sekunden zählen statt der Uhr: Nach dem Aufwachen des Rechners wäre sonst jeder Lauf „hängen geblieben“
  setInterval(() => {
    silent++;
    if (silent > STUCK_S || orphaned()) finish(true);
  }, 1000);
  // Strg+C und Verwandte gelten dem Test, der Wächter räumt danach noch auf
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => {});
}

if (process.argv[1] === SELF && process.argv[2] === 'watch') watch(Number(process.argv[3]), process.argv[4]);
