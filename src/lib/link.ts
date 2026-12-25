import { router } from 'expo-router';
import { Platform, type GestureResponderEvent } from 'react-native';

/**
 * Props that make a Pressable a link to a screen: a real <a href> on the web
 * (Enter works, it opens in a new tab, screen readers say "link"), a press on
 * phones. react-native-web ignores Enter on role="link" without an href.
 */
export function linkTo(href: string, go: () => void = () => router.push(href as never)): object {
  return {
    role: 'link',
    href,
    onPress: (e: GestureResponderEvent) => {
      if (Platform.OS === 'web') {
        const { metaKey, ctrlKey, shiftKey } = e as unknown as MouseEvent;
        if (metaKey || ctrlKey || shiftKey) return; // the browser opens a tab or window
        e.preventDefault();
      }
      go();
    },
  };
}
