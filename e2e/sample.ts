// Everyone and everything here is made up.

// The time in the browser: 1:30 in the morning of Tuesday 29 December 2026 in
// Manila, while it is still the 28th in UTC.
export const now = '2026-12-28T17:30:00Z';

export type Account = { id: string; email: string; name: string; isHost: boolean };

export const password = 'sample-password';
export const host: Account = { id: '00000000-0000-4000-8000-0000000000a1', email: 'host@example.test', name: 'Sample Host', isHost: true };
export const guest: Account = { id: '00000000-0000-4000-8000-0000000000b2', email: 'guest@example.test', name: 'Sample Guest', isHost: false };

const point = (lng: number, lat: number) => ({ type: 'Point', coordinates: [lng, lat] });

export const cities = [
  { id: 1, slug: 'makati', name: 'Makati', province: 'Metro Manila', region: 'NCR', is_metro_manila: true, center: point(121.02, 14.55), dotproperty_path: 'x/makati', sort: 10 },
  { id: 2, slug: 'cebu-city', name: 'Cebu City', province: 'Cebu', region: 'Region VII', is_metro_manila: false, center: point(123.89, 10.31), dotproperty_path: 'x/cebu', sort: 20 },
  { id: 3, slug: 'baguio', name: 'Baguio', province: 'Benguet', region: 'CAR', is_metro_manila: false, center: point(120.59, 16.41), dotproperty_path: null, sort: 30 },
];

const stay = {
  host_id: host.id, bathrooms: 1, floor_sqm: 30, monthly_php: null, photos: [], published: true,
  host: { id: host.id, display_name: host.name, bio: 'A made-up host.', avatar_url: null, created_at: '2026-11-30T20:00:00+00:00' },
};

export const studio = {
  ...stay, id: 1, title: 'Lantern studio by the creek', description: 'An invented studio.', kind: 'condo', city_id: 1, area: 'Sample Village',
  bedrooms: 0, max_guests: 2, nightly_php: 2000, cleaning_fee_php: 500, min_nights: 1, instant_book: true, amenities: ['wifi', 'aircon'],
  art_seed: 11, rating_avg: 4.8, rating_count: 5, location: point(121.021, 14.551), city: { slug: 'makati', name: 'Makati' },
};
export const house = {
  ...stay, id: 2, title: 'Blue door house on the hill', description: 'An invented house.', kind: 'house', city_id: 3, area: 'Pine Corner',
  bedrooms: 3, max_guests: 6, nightly_php: 3500, cleaning_fee_php: 0, min_nights: 2, instant_book: false, amenities: ['wifi', 'parking'],
  art_seed: 22, rating_avg: null, rating_count: 0, location: point(120.6, 16.4), city: { slug: 'baguio', name: 'Baguio' },
};
export const room = {
  ...stay, id: 3, title: 'Quiet room near the market', description: 'An invented room.', kind: 'room', city_id: 1, area: 'Test Heights',
  bedrooms: 1, max_guests: 1, nightly_php: 900, cleaning_fee_php: 0, min_nights: 1, instant_book: false, amenities: ['wifi'],
  art_seed: 33, rating_avg: null, rating_count: 0, location: point(121.03, 14.56), city: { slug: 'makati', name: 'Makati' },
};

// Where they really are; `location` above is the approximate point everyone gets.
export const spots = [
  { stay_id: 1, location: point(121.0235, 14.5525) },
  { stay_id: 2, location: point(120.6025, 16.402) },
  { stay_id: 3, location: point(121.0275, 14.5585) },
];

// The studio costs more on New Year's Eve.
export const season = { stay: 1, night: '2026-12-31', price: 3000, label: 'New Year' };

export const reviews = [
  // 1 December in Manila, still November in UTC.
  { id: 1, stay_id: 1, rating: 5, body: 'A made-up review.', created_at: '2026-11-30T20:00:00+00:00', author: { display_name: 'Sample Reviewer' } },
];

export const medians: Record<string, { rent: number; sale: number }> = {
  makati: { rent: 35000, sale: 8_200_000 },
  'cebu-city': { rent: 24000, sale: 5_100_000 },
};
