import { Pressable, View } from 'react-native';
import type { StayHit } from '../lib/api';
import { BEDS_LABEL, KIND_LABEL, distance, php, plural } from '../lib/format';
import { linkTo } from '../lib/link';
import { C, themed } from '../theme';
import { StayArt } from './StayArt';
import { Icon, Row, Stars, T } from './ui';

export function StayCard({ stay, query, highlighted, onHover, compact }: {
  stay: StayHit; query?: string; highlighted?: boolean; onHover?: (id: number | null) => void; compact?: boolean;
}) {
  // One name for the whole card, with everything the card shows.
  const label = [
    stay.title,
    stay.area ? `${stay.area}, ${stay.city_name}` : stay.city_name,
    `${KIND_LABEL[stay.kind]}, ${BEDS_LABEL(stay.bedrooms)}, ${plural(stay.max_guests, 'guest')}`,
    stay.distance_m != null ? distance(stay.distance_m) : null,
    `${php(stay.nightly_php)} a night`,
    stay.rating_count && stay.rating_avg != null ? `rated ${Number(stay.rating_avg).toFixed(2)} out of 5` : 'new',
    stay.instant_book ? 'instant book' : null,
  ].filter(Boolean).join(', ');
  return (
    <Pressable
      {...linkTo(`/stays/${stay.id}${query ? `?${query}` : ''}`)}
      onHoverIn={() => onHover?.(stay.id)}
      onHoverOut={() => onHover?.(null)}
      style={({ pressed }) => [s.card, compact && s.compact, highlighted && s.highlighted, pressed && { opacity: 0.85 }]}
      accessibilityLabel={label}
    >
      <StayArt seed={stay.art_seed} kind={stay.kind} photo={stay.photo} style={compact ? { width: 120 } : undefined} />
      <View style={{ gap: 3, flex: 1, paddingTop: compact ? 0 : 4 }}>
        <Row justify="space-between" align="flex-start">
          <T v="label" numberOfLines={1} style={{ flex: 1 }}>{stay.area ? `${stay.area}, ${stay.city_name}` : stay.city_name}</T>
          <Stars value={stay.rating_avg} count={stay.rating_count} />
        </Row>
        <T v="small" color={C.muted} numberOfLines={1}>{stay.title}</T>
        <T v="small" color={C.muted}>
          {KIND_LABEL[stay.kind]} · {BEDS_LABEL(stay.bedrooms)} · {plural(stay.max_guests, 'guest')}
          {stay.distance_m != null ? ` · ${distance(stay.distance_m)}` : ''}
        </T>
        <Row gap={6} style={{ marginTop: 2 }}>
          <T v="label">{php(stay.nightly_php)}</T>
          <T v="small" color={C.muted}>night</T>
          {stay.instant_book ? <Icon name="flash" size={13} color={C.gold} /> : null}
        </Row>
      </View>
    </Pressable>
  );
}

const s = themed(() => ({
  card: { gap: 8, borderRadius: 16, padding: 4 },
  compact: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  highlighted: { backgroundColor: C.primarySoft },
}));
