import { playsText } from '../../format.js';

// „616 Wiedergaben“ mit kräftiger Zahl: In den Ranglisten sieht man zuerst, wie oft
export function Plays({ n }) {
  const [value, word] = playsText(n).split(' ');
  return (
    <>
      <b className="sx-n">{value}</b>
      {' '}
      {word}
    </>
  );
}
