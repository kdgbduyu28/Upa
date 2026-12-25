export type MapStay = { id: number; lat: number; lng: number; nightly_php: number; title?: string };

export type StayMapProps = {
  stays?: MapStay[];
  selectedId?: number | null;
  onSelect?: (id: number) => void;
  center?: { lat: number; lng: number };
  zoom?: number;
  onBounds?: (b: { west: number; south: number; east: number; north: number }) => void;
  height?: number;
  /** A single exact pin: for the host, or a guest with a confirmed booking. */
  pinAt?: { lat: number; lng: number };
  /** Where a place is, give or take: a circle and no pin. */
  area?: { lat: number; lng: number; metres: number };
  /** Host editor: tap the map to move the pin (on the web also Enter, which puts it in the middle). */
  onPick?: (lat: number, lng: number) => void;
  /** Zoom to fit the stays (or the pin or area) when they change. */
  fit?: boolean;
  /** What the map shows, for screen readers. */
  label?: string;
};
