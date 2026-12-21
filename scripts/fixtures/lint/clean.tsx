// Debe pasar: el texto llega por props (en la web, desde messages/es.json).
export function Clean({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  );
}
