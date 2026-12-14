// Nur lesende Statistikabfragen einmal wiederholen, solange der Zeitraum noch offen ist.
export async function loadStats(read, active, wait = () => new Promise((resolve) => setTimeout(resolve, 1500))) {
  try {
    return await read();
  } catch (error) {
    if (!active() || !(error.status === 0 || error.status >= 500)) throw error;
    await wait();
    if (!active()) throw error;
    return read();
  }
}
