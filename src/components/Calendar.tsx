// Month-grid date range picker. Taken nights (from stay_calendar) can't be
// selected and a range can't run across them; the check-out day itself may be
// a taken night, since the guest leaves that morning.
//
// On the web each month is one tab stop: arrow keys move by day and week, Home
// and End to the ends of the week, Page Up and Page Down by month, Enter or
// Space picks. Days that can't be picked can still be reached, so a keyboard
// or screen reader user can find out why.
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { CalendarDay } from '../lib/api';
import { addDays, addMonths, fmtDayFull, fmtMonth, php, today } from '../lib/format';
import { C, themed } from '../theme';
import { aria, Icon, Row, T } from './ui';

const WEEK = [['Su', 'Sunday'], ['Mo', 'Monday'], ['Tu', 'Tuesday'], ['We', 'Wednesday'], ['Th', 'Thursday'], ['Fr', 'Friday'], ['Sa', 'Saturday']];

export type Range = { checkIn: string | null; checkOut: string | null };

const firstOf = (day: string) => `${day.slice(0, 7)}-01`;
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

export function Calendar({ days, value, onChange, months = 1, firstMonth, onMonthChange, showPrices, mode = 'range' }: {
  days?: Map<string, CalendarDay>;
  value: Range;
  onChange: (r: Range) => void;
  months?: 1 | 2;
  firstMonth?: string;
  onMonthChange?: (firstDayOfMonth: string) => void;
  showPrices?: boolean;
  /** 'range' for guests picking a stay; 'block' lets hosts pick any free range. */
  mode?: 'range' | 'block';
}) {
  const t = today();
  const [month, setMonth] = useState(() => firstOf(firstMonth ?? value.checkIn ?? t));
  // The day the arrow keys last reached.
  const [cursor, setCursor] = useState<string | null>(null);
  const cells = useRef(new Map<string, { focus: () => void }>());
  const wantsFocus = useRef(false);

  const show = (first: string) => {
    if (first < firstOf(t) || first === month) return;
    setMonth(first);
    onMonthChange?.(first);
  };

  const taken = (d: string) => {
    const s = days?.get(d)?.status;
    return s === 'booked' || s === 'blocked';
  };

  // Picking a check-out: the first taken night after check-in can still be the
  // day the guest leaves, but no taken night after it can.
  let lastOut: string | null = null;
  if (value.checkIn && !value.checkOut) {
    let x = value.checkIn;
    for (let n = 0; n < 180 && !taken(x); n++) x = addDays(x, 1);
    if (taken(x)) lastOut = x;
  }
  const canPick = (d: string) => d >= t && (!taken(d) || d === lastOut);

  const pick = (d: string) => {
    if (!canPick(d)) return;
    const { checkIn, checkOut } = value;
    if (!checkIn || checkOut || d <= checkIn) onChange({ checkIn: d, checkOut: null });
    // Past a taken night the range can't continue, so this starts a new one.
    else if (lastOut && d > lastOut) onChange({ checkIn: d, checkOut: null });
    else onChange({ checkIn, checkOut: d });
  };

  const monthsShown = months === 2 ? [month, addMonths(month, 1)] : [month];
  const inView = (d: string | null): d is string => !!d && monthsShown.some((m) => m.slice(0, 7) === d.slice(0, 7));
  const tabStop = [cursor, value.checkIn, t].find(inView) ?? month;

  const moveTo = (day: string) => {
    const d = day < t ? t : day;
    wantsFocus.current = true;
    setCursor(d);
    if (inView(d)) return;
    const first = firstOf(d);
    const back = first > month ? addMonths(first, 1 - months) : first;
    show(back < firstOf(t) ? firstOf(t) : back);
  };
  useEffect(() => {
    if (!wantsFocus.current || !cursor) return;
    wantsFocus.current = false;
    cells.current.get(cursor)?.focus();
  }, [cursor, month]);

  const onKey = (d: string, e: { key: string; preventDefault: () => void }) => {
    const to: Record<string, () => string> = {
      ArrowLeft: () => addDays(d, -1), ArrowRight: () => addDays(d, 1),
      ArrowUp: () => addDays(d, -7), ArrowDown: () => addDays(d, 7),
      Home: () => addDays(d, -weekday(d)), End: () => addDays(d, 6 - weekday(d)),
      PageUp: () => addMonths(d, -1), PageDown: () => addMonths(d, 1),
    };
    if (e.key === ' ') pick(d); // Pressable handles Enter, but Space only on buttons.
    else if (to[e.key]) moveTo(to[e.key]());
    else return;
    e.preventDefault();
  };

  return (
    <View style={{ gap: 8 }}>
      <Row justify="space-between">
        <Pressable onPress={() => show(addMonths(month, -1))} disabled={month <= firstOf(t)} accessibilityRole="button"
          accessibilityLabel="Previous month" style={[s.nav, month <= firstOf(t) && { opacity: 0.35 }]}>
          <Icon name="chevron-back" size={18} color={C.text} />
        </Pressable>
        <T v="label" {...aria({ 'aria-live': 'polite' })}>{monthsShown.map(fmtMonth).join('  ·  ')}</T>
        <Pressable onPress={() => show(addMonths(month, 1))} accessibilityRole="button" accessibilityLabel="Next month" style={s.nav}>
          <Icon name="chevron-forward" size={18} color={C.text} />
        </Pressable>
      </Row>
      <Row align="flex-start" gap={20} wrap>
        {monthsShown.map((m) => (
          <MonthGrid key={m} first={m} today={t} days={days} value={value} canPick={canPick} onPick={pick} showPrices={showPrices} mode={mode}
            tabStop={tabStop} onKey={onKey}
            cellRef={(d, el) => { if (el) cells.current.set(d, el); else cells.current.delete(d); }} />
        ))}
      </Row>
    </View>
  );
}

function MonthGrid({ first, today: t, days, value, canPick, onPick, showPrices, mode, tabStop, onKey, cellRef }: {
  first: string; today: string; days?: Map<string, CalendarDay>; value: Range;
  canPick: (d: string) => boolean; onPick: (d: string) => void;
  showPrices?: boolean; mode: 'range' | 'block';
  tabStop: string; onKey: (d: string, e: { key: string; preventDefault: () => void }) => void;
  cellRef: (d: string, el: { focus: () => void } | null) => void;
}) {
  const [y, m] = first.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(weekday(first)).fill(null)];
  for (let d = 1; d <= count; d++) cells.push(`${first.slice(0, 8)}${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));

  const cell = (d: string) => {
    const info = days?.get(d);
    const past = d < t;
    const isTaken = info?.status === 'booked' || info?.status === 'blocked';
    const inRange = !!value.checkIn && !!value.checkOut && d > value.checkIn && d < value.checkOut;
    const isEnd = d === value.checkIn || d === value.checkOut;
    const disabled = !canPick(d);
    const label = [
      fmtDayFull(d),
      past ? 'past' : isTaken ? info?.status : null,
      isTaken && !disabled ? 'check-out only' : null,
      showPrices && info && !past && !isTaken ? `${php(info.nightly_php)}${info.label ? ` ${info.label}` : ''}` : null,
      d === value.checkIn ? 'check-in' : d === value.checkOut ? 'check-out' : inRange ? 'in your dates' : null,
    ].filter(Boolean).join(', ');
    return (
      <Pressable
        key={d}
        ref={(el) => cellRef(d, el as unknown as { focus: () => void } | null)}
        onPress={() => onPick(d)}
        accessibilityLabel={label}
        accessibilityState={{ disabled, selected: isEnd }}
        // Not `disabled`, which would take the day away from the arrow keys.
        {...aria({
          role: 'gridcell', 'aria-selected': isEnd || inRange, accessibilityDisabled: disabled || undefined,
          tabIndex: d === tabStop ? 0 : -1, onKeyDown: (e: { key: string; preventDefault: () => void }) => onKey(d, e),
        })}
        style={[s.cell, inRange && s.inRange, isEnd && s.end, disabled && ({ cursor: 'auto' } as object)]}
      >
        <T v="small" style={[
          { fontWeight: isEnd ? '800' : '500' },
          disabled && { color: C.muted, opacity: 0.5 },
          isTaken && !isEnd && { textDecorationLine: 'line-through' },
          isEnd && { color: C.onColor },
        ]}>
          {Number(d.slice(8))}
        </T>
        {showPrices && info && !past && !isTaken ? (
          <T v="small" style={[s.price, info.label ? { color: C.primaryText } : null, isEnd && { color: C.onColor }]}>
            {Math.round(Number(info.nightly_php) / 100) / 10}k
          </T>
        ) : null}
        {mode === 'block' && info?.status === 'blocked' ? <View style={s.blockedDot} /> : null}
      </Pressable>
    );
  };

  return (
    <View {...aria({ role: 'grid', 'aria-label': fmtMonth(first) })} style={{ flexGrow: 1, flexBasis: 280, maxWidth: 380 }}>
      <View {...aria({ role: 'row' })} style={s.week}>
        {WEEK.map(([short, long]) => (
          <T key={short} v="small" color={C.muted} style={s.weekday} {...aria({ role: 'columnheader', 'aria-label': long })}>{short}</T>
        ))}
      </View>
      {weeks.map((week, w) => (
        <View key={w} {...aria({ role: 'row' })} style={s.week}>
          {week.map((d, i) => (d ? cell(d) : <View key={`e${i}`} {...aria({ role: 'gridcell' })} style={s.cell} />))}
        </View>
      ))}
    </View>
  );
}

const s = themed(() => ({
  nav: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  week: { flexDirection: 'row' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', paddingVertical: 4 },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  inRange: { backgroundColor: C.primarySoft, borderRadius: 0 },
  end: { backgroundColor: C.primary },
  price: { fontSize: 10, lineHeight: 12, color: C.muted },
  blockedDot: { position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2, backgroundColor: C.muted },
}));
