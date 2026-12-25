import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { signOut, useAuth } from '../lib/auth';
import { useLayout } from '../lib/hooks';
import { linkTo } from '../lib/link';
import { C, MAX_WIDTH, themed } from '../theme';
import { aria, Dialog, Icon, Row, T } from './ui';

type NavItem = { href: string; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; when?: 'signedIn' | 'host' };

const ITEMS: NavItem[] = [
  { href: '/stays', label: 'Stays', icon: 'bed-outline' },
  { href: '/market', label: 'Merkado', icon: 'stats-chart-outline' },
  { href: '/market/check', label: 'Rent check', icon: 'pricetag-outline' },
  { href: '/under-the-hood', label: 'Under the hood', icon: 'code-slash-outline' },
  { href: '/trips', label: 'Trips', icon: 'airplane-outline', when: 'signedIn' },
  { href: '/host', label: 'Hosting', icon: 'home-outline', when: 'host' },
];

export function TopBar() {
  const { wide, desktop } = useLayout();
  const path = usePathname();
  const session = useAuth((s) => s.session);
  const profile = useAuth((s) => s.profile);
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();

  const items = ITEMS.filter((i) => !i.when || (i.when === 'signedIn' ? !!session : !!profile?.is_host));
  const active = (href: string) => (href === '/market' ? path === '/market' : path.startsWith(href));

  const current = (href: string) => aria({ 'aria-current': active(href) ? 'page' : undefined });
  const navigate = (href: string) => linkTo(href, () => router.navigate(href as never));
  const fromMenu = (href: string) => linkTo(href, () => { setOpen(false); router.push(href as never); });

  return (
    <View {...aria({ role: 'banner' })} style={[s.bar, { paddingTop: insets.top }]}>
      <Row style={s.inner} justify="space-between">
        <Pressable {...navigate('/')} accessibilityLabel="Upa home">
          <Row gap={8}>
            <View style={s.logo}><Icon name="home" size={16} color={C.onColor} /></View>
            <T v="h2" style={{ letterSpacing: -0.5 }}>upa</T>
          </Row>
        </Pressable>

        {desktop ? (
          <Row gap={4} {...aria({ role: 'navigation', 'aria-label': 'Main' })}>
            {items.map((i) => (
              <Pressable key={i.href} {...navigate(i.href)} {...current(i.href)} style={[s.link, active(i.href) && s.linkOn]}>
                <T v="small" style={{ fontWeight: active(i.href) ? '700' : '500' }}>{i.label}</T>
              </Pressable>
            ))}
          </Row>
        ) : null}

        <Row gap={8}>
          {session ? (
            wide ? (
              <Pressable {...linkTo('/account')} style={s.avatar} accessibilityLabel="Account">
                <T v="label" color={C.onColor}>{(profile?.display_name ?? '?').slice(0, 1).toUpperCase()}</T>
              </Pressable>
            ) : null
          ) : (
            <Pressable {...linkTo('/sign-in')} style={s.signIn}>
              <T v="small" style={{ fontWeight: '700' }}>Sign in</T>
            </Pressable>
          )}
          {!desktop ? (
            <Pressable onPress={() => setOpen(true)} style={s.menuBtn} accessibilityRole="button" accessibilityLabel="Menu"
              {...aria({ 'aria-haspopup': 'dialog', 'aria-expanded': open })}>
              <Icon name="menu" size={22} color={C.text} />
            </Pressable>
          ) : null}
        </Row>
      </Row>

      <Dialog label="Menu" visible={open} onClose={() => setOpen(false)} style={{ alignItems: 'flex-end' }}>
        <View style={[s.sheet, { paddingTop: insets.top + 12 }]}>
          <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close menu" style={[s.menuBtn, { alignSelf: 'flex-end' }]}>
            <Icon name="close" size={22} color={C.text} />
          </Pressable>
          {items.map((i) => (
            <Pressable key={i.href} {...fromMenu(i.href)} {...current(i.href)} style={[s.sheetItem, active(i.href) && s.linkOn]}>
              <Icon name={i.icon} size={20} color={C.text} />
              <T v="h3">{i.label}</T>
            </Pressable>
          ))}
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 8 }} />
          {session ? (
            <>
              <Pressable {...fromMenu('/account')} style={s.sheetItem}>
                <Icon name="person-circle-outline" size={20} color={C.text} />
                <T v="h3">{profile?.display_name ?? 'Account'}</T>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => { setOpen(false); signOut(); }} style={s.sheetItem}>
                <Icon name="log-out-outline" size={20} color={C.text} />
                <T v="h3">Sign out</T>
              </Pressable>
            </>
          ) : (
            <Pressable {...fromMenu('/sign-in')} style={s.sheetItem}>
              <Icon name="log-in-outline" size={20} color={C.text} />
              <T v="h3">Sign in</T>
            </Pressable>
          )}
          <Pressable {...fromMenu('/about')} style={s.sheetItem}>
            <Icon name="information-circle-outline" size={20} color={C.text} />
            <T v="h3">About the data</T>
          </Pressable>
        </View>
      </Dialog>
    </View>
  );
}

const s = themed(() => ({
  bar: { backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line },
  inner: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: 16, height: 60 },
  logo: { width: 30, height: 30, borderRadius: 9, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  link: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  linkOn: { backgroundColor: C.surface },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' },
  signIn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: C.line },
  menuBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  sheet: { width: 300, maxWidth: '85%', height: '100%', backgroundColor: C.card, paddingHorizontal: 12, gap: 2 },
  sheetItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 12 },
}));
