// Small shared building blocks. Styles read the active palette through `themed`.
import { Ionicons } from '@expo/vector-icons';
import { useId, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text as RNText, TextInput, View,
  type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewProps, type ViewStyle,
} from 'react-native';
import { C, MAX_WIDTH, RADIUS, themed } from '../theme';
import { linkTo } from '../lib/link';
import { NotConnected } from '../lib/supabase';

type IconName = ComponentProps<typeof Ionicons>['name'];

/**
 * Web accessibility props that React Native's types don't know, for spreading.
 * react-native-web drops accessibilityState, accessibilityValue and
 * accessibilityHint, so state has to be given as aria-* (aria-pressed and so on).
 */
export const aria = (props: Record<string, unknown>) => props as object;

/** An icon beside words. Hidden from screen readers, which would read the font's private character. */
export function Icon(props: ComponentProps<typeof Ionicons>) {
  return <Ionicons {...props} {...aria({ 'aria-hidden': true })} />;
}

// --- text -------------------------------------------------------------------

type Variant = 'display' | 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'label' | 'mono';

/** `level` makes it a heading (<h1>…<h3>); `v` is only how it looks. */
export function T({ v = 'body', level, color, style, children, ...rest }: Omit<TextProps, 'style'> & {
  v?: Variant; level?: 1 | 2 | 3; color?: string; style?: StyleProp<TextStyle>; children: ReactNode;
}) {
  return (
    <RNText {...rest} {...(level ? aria({ role: 'heading', 'aria-level': level }) : null)} style={[s[v], color ? { color } : null, style]}>
      {children}
    </RNText>
  );
}

/** A heading for screen readers on a screen that shows none. */
export function HiddenHeading({ children }: { children: ReactNode }) {
  return <T level={1} style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>{children}</T>;
}

// --- layout -----------------------------------------------------------------

/** A scrolling page with the content centred at a readable width. */
export function Page({ children, max = MAX_WIDTH, scroll = true, pad = true }: {
  children: ReactNode; max?: number; scroll?: boolean; pad?: boolean;
}) {
  const inner = <View {...aria({ role: 'main' })} style={[s.pageInner, { maxWidth: max }, pad && s.pagePad]}>{children}</View>;
  if (!scroll) return <View style={s.page}>{inner}</View>;
  return (
    <ScrollView style={s.page} contentContainerStyle={s.pageContent} keyboardShouldPersistTaps="handled">
      {inner}
      <Footer />
    </ScrollView>
  );
}

function Footer() {
  return (
    <View style={s.footer}>
      <T v="small" color={C.muted}>
        Upa is a portfolio project. Market figures come from public listings on Dot Property, AirDNA and the BSP;
        stays and hosts are demo data.
      </T>
    </View>
  );
}

export function Row({ children, gap = 8, wrap, align = 'center', justify, style, ...rest }: Omit<ViewProps, 'style'> & {
  children: ReactNode; gap?: number; wrap?: boolean; align?: ViewStyle['alignItems'];
  justify?: ViewStyle['justifyContent']; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View {...rest} style={[{ flexDirection: 'row', gap, alignItems: align, justifyContent: justify, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>
      {children}
    </View>
  );
}

export function Card({ children, style, href, pad = 16 }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; href?: string; pad?: number;
}) {
  if (href) {
    return (
      <Pressable {...linkTo(href)} style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        s.card, { padding: pad }, hovered && s.cardHover, pressed && { opacity: 0.85 }, style,
      ]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[s.card, { padding: pad }, style]}>{children}</View>;
}

export function Section({ title, sub, right, children, style }: {
  title: string; sub?: string; right?: ReactNode; children: ReactNode; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ gap: 12, marginTop: 28 }, style]}>
      <Row justify="space-between" align="flex-end" wrap>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <T v="h2" level={2}>{title}</T>
          {sub ? <T v="small" color={C.muted}>{sub}</T> : null}
        </View>
        {right}
      </Row>
      {children}
    </View>
  );
}

// --- controls ---------------------------------------------------------------

/** A labelled set of choices: the label names the group for screen readers. */
export function Choices({ label, gap = 6, children }: { label: string; gap?: number; children: ReactNode }) {
  const id = useId();
  return (
    <View {...aria({ role: 'group', 'aria-labelledby': id })} style={{ gap }}>
      <T v="label" nativeID={id}>{label}</T>
      {children}
    </View>
  );
}

/** `label` replaces the title for screen readers when the title alone is not enough. */
export function Button({ title, label, onPress, kind = 'primary', icon, loading, disabled, small, style }: {
  title: string; label?: string; onPress?: () => void; kind?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'teal';
  icon?: IconName; loading?: boolean; disabled?: boolean; small?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: C.primary, teal: C.teal, secondary: C.surface, ghost: 'transparent', danger: C.dangerSoft }[kind];
  const fg = { primary: C.onColor, teal: C.onColor, secondary: C.text, ghost: C.primaryText, danger: C.dangerText }[kind];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      {...aria({ 'aria-busy': loading || undefined, 'aria-label': label })}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        s.button, small && s.buttonSmall, { backgroundColor: bg },
        kind === 'secondary' && { borderWidth: 1, borderColor: C.line },
        (disabled || loading) && { opacity: 0.5 }, hovered && { opacity: 0.9 }, pressed && { opacity: 0.75 }, style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} {...aria({ 'aria-hidden': true })} /> : icon ? <Icon name={icon} size={small ? 15 : 17} color={fg} /> : null}
      <RNText style={[s.buttonText, small && { fontSize: 14 }, { color: fg }]}>{title}</RNText>
    </Pressable>
  );
}

/** A choice that is on or off or, with `opens`, a button that opens a dialog. */
export function Chip({ label, on, onPress, icon, opens }: { label: string; on?: boolean; onPress?: () => void; icon?: IconName; opens?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!on }}
      {...aria(opens ? { 'aria-haspopup': 'dialog' } : { 'aria-pressed': !!on })}
      style={[s.chip, on && { backgroundColor: C.text, borderColor: C.text }]}
    >
      {icon ? <Icon name={icon} size={14} color={on ? C.bg : C.text} /> : null}
      <RNText style={[s.chipText, on && { color: C.bg }]}>{label}</RNText>
    </Pressable>
  );
}

/** `label` names the group when no visible label does (see Choices). */
export function Segmented<T extends string | number>({ options, value, onChange, label }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string;
}) {
  return (
    <View {...(label ? aria({ role: 'group', 'aria-label': label }) : null)} style={s.segmented}>
      {options.map((o) => (
        <Pressable
          key={String(o.value)}
          onPress={() => onChange(o.value)}
          accessibilityRole="button"
          accessibilityState={{ selected: o.value === value }}
          {...aria({ 'aria-pressed': o.value === value })}
          style={[s.segment, o.value === value && s.segmentOn]}
        >
          <RNText style={[s.segmentText, o.value === value && { color: C.text, fontWeight: '700' }]}>{o.label}</RNText>
        </Pressable>
      ))}
    </View>
  );
}

export function Field({ label, hint, error, style, ...input }: TextInputProps & {
  label: string; hint?: string; error?: string | null; style?: StyleProp<ViewStyle>;
}) {
  const id = useId();
  const note = error || hint;
  return (
    <View style={[{ gap: 6 }, style]}>
      <T v="label">{label}</T>
      <TextInput
        placeholderTextColor={C.muted}
        {...input}
        {...aria({ 'aria-label': label, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? id : undefined })}
        style={[s.input, input.multiline && { minHeight: 96, textAlignVertical: 'top' }, error ? { borderColor: C.danger } : null]}
      />
      {error ? <T v="small" nativeID={id} {...aria({ role: 'alert' })} color={C.dangerText}>{error}</T>
        : hint ? <T v="small" nativeID={id} color={C.muted}>{hint}</T> : null}
    </View>
  );
}

export function Stepper({ label, value, onChange, min = 0, max = 99, format }: {
  label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; format?: (v: number) => string;
}) {
  return (
    <Row justify="space-between" style={{ paddingVertical: 6 }} {...aria({ role: 'group', 'aria-label': label })}>
      <T>{label}</T>
      <Row gap={12}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Fewer ${label}`} onPress={() => onChange(Math.max(min, value - 1))} disabled={value <= min} style={[s.step, value <= min && { opacity: 0.35 }]}>
          <Icon name="remove" size={16} color={C.text} />
        </Pressable>
        <T {...aria({ 'aria-live': 'polite' })} style={{ minWidth: 44, textAlign: 'center', fontWeight: '600' }}>{format ? format(value) : value}</T>
        <Pressable accessibilityRole="button" accessibilityLabel={`More ${label}`} onPress={() => onChange(Math.min(max, value + 1))} disabled={value >= max} style={[s.step, value >= max && { opacity: 0.35 }]}>
          <Icon name="add" size={16} color={C.text} />
        </Pressable>
      </Row>
    </Row>
  );
}

// --- display ----------------------------------------------------------------

export function Stat({ label, value, sub, tone, style }: {
  label: string; value: string; sub?: string; tone?: 'good' | 'bad' | 'muted'; style?: StyleProp<ViewStyle>;
}) {
  const subColor = tone === 'good' ? C.goodText : tone === 'bad' ? C.dangerText : C.muted;
  return (
    <View style={[s.stat, style]}>
      <T v="small" color={C.muted}>{label}</T>
      <T v="h1" style={{ fontVariant: ['tabular-nums'] }}>{value}</T>
      {sub ? <T v="small" color={subColor}>{sub}</T> : null}
    </View>
  );
}

export function Pill({ label, tone = 'neutral', icon }: { label: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'teal' | 'primary'; icon?: IconName }) {
  const [bg, fg] = {
    neutral: [C.surface, C.text], good: [C.goodSoft, C.goodText], warn: [C.warnSoft, C.warnText],
    bad: [C.dangerSoft, C.dangerText], teal: [C.tealSoft, C.tealText], primary: [C.primarySoft, C.primaryText],
  }[tone];
  return (
    <View style={[s.pill, { backgroundColor: bg }]}>
      {icon ? <Icon name={icon} size={12} color={fg} /> : null}
      <RNText style={[s.pillText, { color: fg }]}>{label}</RNText>
    </View>
  );
}

export function Notice({ tone = 'info', title, children, action }: {
  /** Errors are announced at once, warnings and good news when the reader pauses. */
  tone?: 'info' | 'warn' | 'error' | 'good'; title?: string; children?: ReactNode; action?: ReactNode;
}) {
  const [bg, fg, icon] = {
    info: [C.tealSoft, C.tealText, 'information-circle-outline'],
    warn: [C.warnSoft, C.warnText, 'alert-circle-outline'],
    error: [C.dangerSoft, C.dangerText, 'close-circle-outline'],
    good: [C.goodSoft, C.goodText, 'checkmark-circle-outline'],
  }[tone] as [string, string, IconName];
  return (
    <View {...aria({ role: tone === 'error' ? 'alert' : tone === 'info' ? undefined : 'status' })} style={[s.notice, { backgroundColor: bg }]}>
      <Icon name={icon} size={20} color={fg} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 2 }}>
        {title ? <T v="label" color={fg}>{title}</T> : null}
        {children ? <T v="small" color={fg}>{children}</T> : null}
      </View>
      {action}
    </View>
  );
}

/** Loading / error / empty states for a data block. */
export function Status({ loading, error, empty, emptyText, onRetry }: {
  loading?: boolean; error?: Error | null; empty?: boolean; emptyText?: string; onRetry?: () => void;
}) {
  if (error) {
    if (error instanceof NotConnected) {
      return <Notice tone="warn" title="Not connected yet">This build has no database configured, so there is nothing to show.</Notice>;
    }
    return (
      <Notice tone="error" title="Couldn't load this" action={onRetry ? <Button small kind="secondary" title="Retry" onPress={onRetry} /> : null}>
        {error.message}
      </Notice>
    );
  }
  if (loading) {
    return (
      <View {...aria({ role: 'status', 'aria-label': 'Loading' })} style={{ padding: 24, alignItems: 'center' }}>
        <ActivityIndicator color={C.primary} {...aria({ 'aria-hidden': true })} />
      </View>
    );
  }
  if (empty) {
    return (
      <View {...aria({ role: 'status' })} style={s.empty}>
        <T color={C.muted} style={{ textAlign: 'center' }}>{emptyText ?? 'Nothing here yet.'}</T>
      </View>
    );
  }
  return null;
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: C.line, marginVertical: 12 }} />;
}

export function Stars({ value, count, size = 14 }: { value: number | null; count?: number; size?: number }) {
  if (value == null || !count) return <T v="small" color={C.muted}>New</T>;
  return (
    <Row gap={4} {...aria({ role: 'img', 'aria-label': `Rated ${Number(value).toFixed(2)} out of 5, ${count} review${count === 1 ? '' : 's'}` })}>
      <Icon name="star" size={size} color={C.gold} />
      <T v="small" style={{ fontWeight: '600' }}>{Number(value).toFixed(2)}</T>
      {count != null ? <T v="small" color={C.muted}>({count})</T> : null}
    </Row>
  );
}

/**
 * A dialog over the page. The Modal keeps focus inside, gives it back on
 * closing and closes on Escape; this adds the name. The backdrop sits behind the content,
 * not around it, so it is not one big button with the controls inside.
 */
export function Dialog({ label, visible, onClose, slide, style, children }: {
  label: string; visible: boolean; onClose: () => void; slide?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType={slide ? 'slide' : 'fade'} onRequestClose={onClose} {...aria({ 'aria-label': label })}>
      <View style={[{ flex: 1, backgroundColor: C.overlay }, style]}>
        {/* tabIndex null: no tab stop at all, so focus starts on the content. */}
        <Pressable onPress={onClose} style={StyleSheet.absoluteFill} {...aria({ 'aria-hidden': true, tabIndex: null })} />
        {children}
      </View>
    </Modal>
  );
}

const s = themed(() => ({
  display: { fontSize: 40, lineHeight: 46, fontWeight: '800', color: C.text, letterSpacing: -0.8 },
  h1: { fontSize: 26, lineHeight: 32, fontWeight: '800', color: C.text, letterSpacing: -0.4 },
  h2: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: C.text },
  h3: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: C.text },
  body: { fontSize: 15, lineHeight: 22, color: C.text },
  small: { fontSize: 13, lineHeight: 18, color: C.text },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: C.text },
  mono: { fontSize: 13, lineHeight: 19, color: C.codeText, fontFamily: Platform.select({ web: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', ios: 'Menlo', default: 'monospace' }) },
  page: { flex: 1, backgroundColor: C.bg },
  pageContent: { flexGrow: 1 },
  pageInner: { width: '100%', alignSelf: 'center', flexGrow: 1 },
  pagePad: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40 },
  footer: { borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 20, paddingHorizontal: 16, alignItems: 'center' },
  card: { backgroundColor: C.card, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: C.line },
  cardHover: { borderColor: C.muted },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, minHeight: 44, borderRadius: RADIUS.md },
  buttonSmall: { minHeight: 34, paddingHorizontal: 12, borderRadius: RADIUS.sm },
  buttonText: { fontSize: 15, fontWeight: '700' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: RADIUS.pill, paddingHorizontal: 12, minHeight: 34 },
  chipText: { fontSize: 14, color: C.text, fontWeight: '500' },
  segmented: { flexDirection: 'row', backgroundColor: C.surface, borderRadius: RADIUS.md, padding: 3, alignSelf: 'flex-start', flexWrap: 'wrap' },
  segment: { paddingHorizontal: 12, minHeight: 34, justifyContent: 'center', borderRadius: RADIUS.sm },
  segmentOn: { backgroundColor: C.card, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  segmentText: { fontSize: 14, color: C.muted, fontWeight: '500' },
  input: { borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: RADIUS.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: C.text, minHeight: 44 },
  step: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  stat: { gap: 2, minWidth: 140, flexGrow: 1, flexBasis: 140 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: RADIUS.pill, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  pillText: { fontSize: 12, fontWeight: '700' },
  notice: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: RADIUS.md, alignItems: 'flex-start' },
  empty: { padding: 28, borderWidth: 1, borderStyle: 'dashed', borderColor: C.line, borderRadius: RADIUS.lg },
}));
