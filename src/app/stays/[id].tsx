import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Calendar, type Range } from '../../components/Calendar';
import { StayArt } from '../../components/StayArt';
import { StayMap } from '../../components/StayMap';
import { aria, Button, Card, Divider, Field, Icon, Notice, Page, Pill, Row, Section, Stars, Status, Stepper, T } from '../../components/ui';
import {
  ApiError, AREA_RADIUS_M, bookStay, favorites, getStay, quoteStay, setFavorite, stayCalendar, stayReviews, staySpot,
  type CalendarDay,
} from '../../lib/api';
import { amenityIcon, amenityLabel } from '../../lib/amenities';
import { useAuth } from '../../lib/auth';
import { groupNights, guestCount, stayDates } from '../../lib/booking';
import { addDays, BEDS_LABEL, fmtDayYear, fmtMonth, fmtRange, KIND_LABEL, manilaDay, php, plural, today } from '../../lib/format';
import { useAsync, useLayout } from '../../lib/hooks';
import { C } from '../../theme';

export default function StayPage() {
  const { desktop, wide } = useLayout();
  const p = useLocalSearchParams<{ id: string; in?: string; out?: string; guests?: string }>();
  const id = Number(p.id);
  const userId = useAuth((s) => s.session?.user.id ?? null);

  const linked = stayDates(p.in, p.out);

  const stay = useAsync(() => getStay(id), [id], { fresh: true });
  const reviews = useAsync(() => stayReviews(id), [id]);
  const [from, setFrom] = useState(() => (linked.checkIn ?? today()).slice(0, 8) + '01');
  const cal = useAsync(() => stayCalendar(id, from, addDays(from, 70)), [id, from]);
  const days = useMemo(() => new Map<string, CalendarDay>((cal.data ?? []).map((d) => [d.day, d])), [cal.data]);
  const favs = useAsync(() => (userId ? favorites() : Promise.resolve([] as number[])), [userId]);

  // The database gives this only to the host and to guests with a confirmed booking.
  const spot = useAsync(() => (userId ? staySpot(id) : Promise.resolve(null)), [id, userId], { fresh: true });

  const [range, setRange] = useState<Range>(linked);
  const [asked, setGuests] = useState(guestCount(p.guests, 30));
  const [note, setNote] = useState('');
  const [booking, setBooking] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const ready = range.checkIn && range.checkOut;
  // Fresh: never show, or let anyone book on, the price of the dates picked before.
  const quote = useAsync(
    () => (ready ? quoteStay(id, range.checkIn!, range.checkOut!) : Promise.resolve(null)),
    [id, range.checkIn, range.checkOut],
    { fresh: true },
  );

  const st = stay.data;
  if (!st) {
    return (
      <Page>
        <Status loading={stay.loading} error={stay.error} empty={!stay.loading} emptyText="This stay doesn't exist or isn't published." onRetry={stay.reload} />
      </Page>
    );
  }

  const guests = Math.min(asked, st.max_guests);
  const isHost = userId === st.host_id;
  const isFav = favs.data?.includes(id) ?? false;
  const q = quote.data;

  const book = async () => {
    if (!userId) {
      router.push(`/sign-in?next=${encodeURIComponent(`/stays/${id}?in=${range.checkIn}&out=${range.checkOut}&guests=${guests}`)}`);
      return;
    }
    setBooking(true);
    setBookError(null);
    try {
      const b = await bookStay(id, range.checkIn!, range.checkOut!, guests, note);
      router.replace(`/trips?booked=${b.id}`);
    } catch (e) {
      const err = e as ApiError;
      setBookError(err.hint === 'dates_taken'
        ? 'Someone just booked some of those nights. The calendar has been refreshed; pick other dates.'
        : err.message);
      cal.reload();
      quote.reload();
    } finally {
      setBooking(false);
    }
  };

  const bookingBox = (
    <Card style={{ gap: 14 }}>
      <Row gap={6} align="flex-end">
        <T v="h2">{php(st.nightly_php)}</T>
        <T color={C.muted}>night</T>
        {st.monthly_php ? <Pill tone="teal" label={`${php(st.monthly_php)}/month for 28+ nights`} /> : null}
      </Row>
      <Calendar days={days} value={range} onChange={setRange} showPrices firstMonth={from}
        onMonthChange={(m) => setFrom(m)} />
      <Status loading={cal.loading && !cal.data} error={cal.error} />
      <Row gap={8} wrap {...aria({ role: 'group', 'aria-label': 'Your dates', 'aria-live': 'polite' })}>
        <Pill label={range.checkIn ? `Check-in ${fmtDayYear(range.checkIn)}` : 'Pick check-in'} tone={range.checkIn ? 'primary' : 'neutral'} />
        <Pill label={range.checkOut ? `Check-out ${fmtDayYear(range.checkOut)}` : 'Pick check-out'} tone={range.checkOut ? 'primary' : 'neutral'} />
        {range.checkIn ? <Button small kind="ghost" title="Clear" onPress={() => setRange({ checkIn: null, checkOut: null })} /> : null}
      </Row>
      <Stepper label="Guests" value={guests} min={1} max={st.max_guests} onChange={setGuests} />

      <View {...aria({ 'aria-live': 'polite' })}>
      {q ? (
        <View style={{ gap: 6 }}>
          {q.monthly_rate_applied ? (
            <Row justify="space-between"><T v="small">Monthly rate × {plural(q.nights, 'night')}</T><T v="small">{php(q.subtotal)}</T></Row>
          ) : (
            groupNights(q.per_night).map((g) => (
              <Row key={g.key} justify="space-between">
                <T v="small">{php(g.price)} × {plural(g.count, 'night')}{g.label ? ` (${g.label})` : ''}</T>
                <T v="small">{php(g.price * g.count)}</T>
              </Row>
            ))
          )}
          {Number(q.cleaning_fee) > 0 ? <Row justify="space-between"><T v="small">Cleaning fee</T><T v="small">{php(q.cleaning_fee)}</T></Row> : null}
          <Row justify="space-between"><T v="small">Service fee (5%)</T><T v="small">{php(q.service_fee)}</T></Row>
          <Divider />
          <Row justify="space-between"><T v="label">Total</T><T v="label">{php(q.total)}</T></Row>
          {!q.meets_min_nights ? <Notice tone="warn">This stay needs at least {q.min_nights} nights.</Notice> : null}
          {!q.available ? <Notice tone="error">Some of these nights are taken.</Notice> : null}
        </View>
      ) : quote.error ? (
        <Status error={quote.error} onRetry={quote.reload} />
      ) : ready ? (
        <T v="small" color={C.muted}>Working out the price…</T>
      ) : (
        <T v="small" color={C.muted}>Pick dates to see the price for each night.{st.min_nights > 1 ? ` Minimum ${st.min_nights} nights.` : ''}</T>
      )}
      </View>

      {ready && !isHost ? (
        <Field label="Message to the host (optional)" value={note} onChangeText={setNote} multiline maxLength={500}
          placeholder="Arrival time, who's coming, questions…" />
      ) : null}
      {bookError ? <Notice tone="error">{bookError}</Notice> : null}
      {isHost ? (
        <Button kind="secondary" title="Edit this stay" icon="create-outline" onPress={() => router.push(`/host/stays/${id}`)} />
      ) : (
        <Button
          title={!userId ? 'Sign in to book' : st.instant_book ? 'Book now' : 'Request to book'}
          icon={st.instant_book ? 'flash' : undefined}
          onPress={book}
          loading={booking}
          disabled={!ready || !q || !q.available || !q.meets_min_nights}
        />
      )}
      <T v="small" color={C.muted} style={{ textAlign: 'center' }}>
        {st.instant_book ? 'Confirmed right away.' : 'The host confirms requests, usually within a day.'} Demo only: no payment is taken.
      </T>
    </Card>
  );

  return (
    <Page>
      <Stack.Screen options={{ title: `${st.title} · Upa` }} />
      <Row justify="space-between" align="flex-start" wrap gap={12}>
        <View style={{ flex: 1, minWidth: 260, gap: 4 }}>
          <T v="h1" level={1}>{st.title}</T>
          <Row gap={10} wrap>
            <Stars value={st.rating_avg} count={st.rating_count} />
            <T v="small" color={C.muted}>{st.area ? `${st.area}, ` : ''}{st.city.name}</T>
            {!st.published ? <Pill tone="warn" label="Draft: only you can see this" /> : null}
          </Row>
        </View>
        {userId && !isHost ? (
          <Button small kind="secondary" icon={isFav ? 'heart' : 'heart-outline'} title={isFav ? 'Saved' : 'Save'}
            onPress={async () => {
              setSaveError(null);
              try { await setFavorite(userId, id, !isFav); favs.reload(); } catch (e) { setSaveError((e as Error).message); }
            }} />
        ) : null}
      </Row>
      {saveError ? <View style={{ marginTop: 12 }}><Notice tone="error">{saveError}</Notice></View> : null}

      <View style={{ marginTop: 16 }}>
        {st.photos.length > 1 ? (
          <ScrollView {...aria({ role: 'region', 'aria-label': 'Photos', tabIndex: 0 })} horizontal pagingEnabled showsHorizontalScrollIndicator contentContainerStyle={{ gap: 8 }}>
            {st.photos.map((ph, i) => <StayArt key={ph} label={`Photo ${i + 1} of ${st.photos.length}: ${st.title}`} seed={st.art_seed} kind={st.kind} photo={ph} style={{ width: wide ? 560 : 320 }} />)}
          </ScrollView>
        ) : (
          <StayArt seed={st.art_seed} kind={st.kind} photo={st.photos[0]} label={`Photo of ${st.title}`} style={{ maxHeight: 420, width: '100%', aspectRatio: wide ? 21 / 9 : 4 / 3 }} />
        )}
      </View>

      <View style={{ flexDirection: desktop ? 'row' : 'column', gap: 32, marginTop: 24, alignItems: 'flex-start' }}>
        <View style={{ flex: desktop ? 1.4 : undefined, width: desktop ? undefined : '100%', gap: 4 }}>
          <T v="h2" level={2}>{KIND_LABEL[st.kind]} hosted by {st.host.display_name}</T>
          <T color={C.muted}>
            {plural(st.max_guests, 'guest')} · {BEDS_LABEL(st.bedrooms)} · {plural(st.bathrooms, 'bath')}
            {st.floor_sqm ? ` · ${Math.round(Number(st.floor_sqm))} m²` : ''}
          </T>
          <Row gap={8} wrap style={{ marginTop: 10 }}>
            {st.instant_book ? <Pill icon="flash" tone="warn" label="Instant book" /> : null}
            {st.min_nights > 1 ? <Pill icon="moon-outline" label={`${st.min_nights}-night minimum`} /> : null}
            <Pill icon="person-outline" label={`Hosting since ${fmtMonth(manilaDay(st.host.created_at))}`} />
          </Row>
          <Divider />
          <T>{st.description}</T>
          {st.host.bio ? (
            <Card style={{ marginTop: 16, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' }}>
                <T v="h3" color={C.onColor}>{st.host.display_name.slice(0, 1)}</T>
              </View>
              <View style={{ flex: 1 }}>
                <T v="label">{st.host.display_name}</T>
                <T v="small" color={C.muted}>{st.host.bio}</T>
              </View>
            </Card>
          ) : null}

          <Section title="What this place offers">
            <Row gap={10} wrap>
              {st.amenities.map((a) => (
                <Row key={a} gap={8} style={{ minWidth: 180, flexBasis: '45%' }}>
                  <Icon name={amenityIcon(a)} size={18} color={C.text} />
                  <T>{amenityLabel(a)}</T>
                </Row>
              ))}
            </Row>
          </Section>

          {!desktop ? <View style={{ marginTop: 28 }}>{bookingBox}</View> : null}

          <Section title="Where you'll be" sub={`${st.area ? `${st.area}, ` : ''}${st.city.name}. ${
            isHost && spot.data ? 'This is the exact spot. Guests see it once their booking is confirmed; until then, only an approximate area.'
              : spot.data ? 'This is the exact spot, shown because you have a booking here.'
                : 'The place is somewhere in this circle, not in the middle of it. You see the exact spot once a booking is confirmed.'}`}>
            {spot.error ? <Status error={spot.error} onRetry={spot.reload} /> : null}
            {spot.data ? (
              <StayMap label="Map with the exact spot" pinAt={spot.data} height={320} />
            ) : (
              <StayMap label="Map of the approximate area" area={{ lat: st.lat, lng: st.lng, metres: AREA_RADIUS_M }} height={320} />
            )}
          </Section>

          <Section title={st.rating_count ? `${Number(st.rating_avg).toFixed(2)} · ${st.rating_count} review${st.rating_count > 1 ? 's' : ''}` : 'Reviews'}>
            <Status loading={reviews.loading} error={reviews.error} empty={!reviews.loading && !reviews.data?.length} emptyText="No reviews yet." />
            <View style={{ gap: 14 }}>
              {reviews.data?.map((r) => (
                <View key={r.id} style={{ gap: 4 }}>
                  <Row gap={8}>
                    <T v="label">{r.author.display_name}</T>
                    <Row gap={2} {...aria({ role: 'img', 'aria-label': `${r.rating} out of 5 stars` })}>{Array.from({ length: 5 }, (_, i) => <Icon key={i} name={i < r.rating ? 'star' : 'star-outline'} size={12} color={C.gold} />)}</Row>
                    <T v="small" color={C.muted}>{fmtMonth(manilaDay(r.created_at))}</T>
                  </Row>
                  {r.body ? <T>{r.body}</T> : null}
                </View>
              ))}
            </View>
          </Section>
        </View>
        {desktop ? <View style={{ flex: 1, position: 'sticky' as never, top: 16 }}>{bookingBox}</View> : null}
      </View>
      {range.checkIn && range.checkOut ? (
        <T v="small" color={C.muted} style={{ marginTop: 16 }}>Selected: {fmtRange(range.checkIn, range.checkOut)}</T>
      ) : null}
    </Page>
  );
}
