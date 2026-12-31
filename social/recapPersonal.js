// Gemeinsame Positivliste für App und Dienst. Kein Gruppenfeld und keine externe Bildadresse im Chat.
const image = (id) => typeof id === 'string' && /^[a-f0-9]{32}$/i.test(id) ? id : null;
const name = (value) => typeof value === 'string' && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) ? value.trim().slice(0, 150) : '';

export function personalScenes({ obsession, producer }) {
  const result = {};
  if (obsession) {
    const { date, plays } = obsession;
    const valid = typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
    if (valid && Number.isInteger(plays) && plays >= 3 && plays <= 86400 && name(obsession.name)) {
      result.obsession = { date, plays, name: name(obsession.name), artist: name(obsession.artist), image: image(obsession.image) };
    }
  }
  if (producer) {
    const { titles, checked, covers } = producer;
    if (Number.isInteger(titles) && Number.isInteger(checked) && titles >= 3 && titles <= checked && checked <= 60 && name(producer.name)) {
      result.producer = { name: name(producer.name), titles, checked, covers: Array.isArray(covers) ? covers.slice(0, 3).map(image).filter(Boolean) : [] };
    }
  }
  return result;
}
