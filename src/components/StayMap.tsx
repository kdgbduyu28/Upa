// Phones: a placeholder until the native map lands (phase 8 uses react-native-maps).
// Opens the location in the phone's maps app instead.
import { Linking, Pressable, View } from 'react-native';
import { C } from '../theme';
import { Icon, T } from './ui';
import type { StayMapProps } from './StayMap.types';

export type { StayMapProps } from './StayMap.types';

export function StayMap({ stays = [], pinAt, area, height = 200 }: StayMapProps) {
  const at = pinAt ?? area ?? (stays[0] ? { lat: stays[0].lat, lng: stays[0].lng } : null);
  return (
    <Pressable
      accessibilityRole="button"
      disabled={!at}
      // `q` puts a pin on the map, which an approximate area should not have.
      onPress={() => at && Linking.openURL(`geo:${at.lat},${at.lng}?${pinAt ? `q=${at.lat},${at.lng}` : 'z=15'}`)}
      style={{ height: Math.min(height, 200), borderRadius: 16, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center', gap: 6 }}
    >
      <Icon name="map-outline" size={28} color={C.muted} />
      <View style={{ alignItems: 'center' }}>
        <T v="small" color={C.muted}>{stays.length ? `${stays.length} stays on the map` : pinAt ? 'Exact spot' : 'Approximate area'}</T>
        {at ? <T v="small" color={C.primaryText}>Open in Maps</T> : null}
      </View>
    </Pressable>
  );
}
