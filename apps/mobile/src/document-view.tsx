import * as WebBrowser from 'expo-web-browser';
import { useEffect, useReducer, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View, type GestureResponderEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import type { PreviewInput } from '@yargote/artifacts-client';
import { WebView, type WebViewProps } from 'react-native-webview';
import { artifacts } from './api.ts';
import { startOpen, type OpenTrace } from './open-timing.ts';
import { documentNotice, grantEvent, grantFailure, httpFailure, navigationOf, nextChrome, nextDocument, opening, webUrl, webViewFailure } from './reader.ts';
import { endSession, publicationOrigin } from './session.ts';
import { useTheme } from './theme.ts';

export type ChromeControl = { shown: boolean; locked: boolean; show: (shown: boolean) => void };

type Handler<K extends keyof WebViewProps> = NonNullable<WebViewProps[K]>;

const shouldStart: Handler<'onShouldStartLoadWithRequest'> = (request) => {
  const navigation = navigationOf(request, publicationOrigin);
  if (navigation === 'browser') void WebBrowser.openBrowserAsync(request.url);
  return navigation === 'load';
};

const openWindow: Handler<'onOpenWindow'> = ({ nativeEvent: { targetUrl } }) => {
  if (webUrl(targetUrl)) void WebBrowser.openBrowserAsync(targetUrl);
};

// The reader mounts this only for the page on screen: Android's incognito mode clears the app-wide cookie jar on every mount, so a preloaded neighbour would race the current page's preview cookie.
export function DocumentView({ preview, chrome }: { preview: PreviewInput; chrome: ChromeControl }) {
  const theme = useTheme();
  const [load, dispatch] = useReducer(nextDocument, opening);
  const gestures = useChromeGestures(chrome);
  const cover = useLoadingCover(load.kind === 'shown');
  const granting = load.kind === 'granting' ? load.attempt : undefined;
  const { artifactId, revisionId } = preview;
  const trace = useRef<OpenTrace>(undefined);
  trace.current ??= startOpen(artifactId);

  useEffect(() => {
    if (granting === undefined) return;
    void artifacts.preview(preview).then((grant) => { trace.current?.mark('granted'); return dispatch(grantEvent(granting, grant.url, publicationOrigin)); }, async (error: unknown) => {
      const outcome = grantFailure(error);
      if (outcome.kind === 'unauthorized') return endSession(outcome.notice);
      trace.current?.mark('failed');
      dispatch({ ...outcome, attempt: granting });
    });
  }, [artifactId, revisionId, granting]);

  if (load.kind === 'failed') {
    return (
      <View style={[styles.center, { backgroundColor: theme.bg }]}>
        <Text accessibilityRole="alert" selectable style={[styles.message, { color: load.reason === 'offline' ? theme.text2 : theme.danger }]}>{documentNotice(load)}</Text>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => dispatch({ kind: 'retried' })}>
          <Text style={[styles.button, { color: theme.accent }]}>Reintentar</Text>
        </Pressable>
      </View>
    );
  }
  const { attempt } = load;
  const crashed = () => dispatch({ kind: 'failed', attempt, reason: 'rejected', message: 'el visor se cerró inesperadamente.' });
  return (
    <View style={[styles.fill, { backgroundColor: theme.bg }]} onTouchStart={gestures.onTouchStart} onTouchMove={gestures.onTouchMove}>
      {load.kind !== 'granting' && (
        // incognito gives each iOS WebView its own store that dies with it, so a preview cookie never outlives the reader or the session.
        // Scripts stay off because the Worker renders the script-free page for app WebViews anyway.
        <WebView
          testID="document"
          source={{ uri: load.url }}
          incognito
          javaScriptEnabled={false}
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={shouldStart}
          onOpenWindow={openWindow}
          onLoadStart={() => trace.current?.mark('loadStart')}
          onLoad={() => { trace.current?.mark('loaded'); dispatch({ kind: 'loaded', attempt }); }}
          onError={({ nativeEvent }) => { trace.current?.mark('failed'); dispatch({ ...webViewFailure(nativeEvent), attempt }); }}
          onHttpError={({ nativeEvent }) => dispatch({ ...httpFailure(nativeEvent.statusCode), attempt })}
          onContentProcessDidTerminate={crashed}
          onRenderProcessGone={crashed}
          onScroll={gestures.onScroll}
          style={{ backgroundColor: theme.bg }}
        />
      )}
      {cover.covering && (
        <Animated.View testID="document-loading" pointerEvents={load.kind === 'shown' ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: theme.bg, opacity: cover.opacity }]}>
          <ActivityIndicator color={theme.text3} />
        </Animated.View>
      )}
    </View>
  );
}

// WebKit reports the load once the preview page paints, but the framed document paints a frame later, so cutting the cover on load flashes the frame's white background. Easing in keeps the cover nearly opaque over that frame.
function useLoadingCover(shown: boolean) {
  const opacity = useRef(new Animated.Value(1)).current;
  const [faded, setFaded] = useState(false);
  useEffect(() => {
    if (!shown) { opacity.setValue(1); setFaded(false); return; }
    const fade = Animated.timing(opacity, { toValue: 0, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true });
    fade.start(({ finished }) => { if (finished) setFaded(true); });
    return () => fade.stop();
  }, [shown, opacity]);
  return { opacity, covering: !shown || !faded };
}

// The preview page frames the document in a full-height iframe, so the main frame may never scroll. Vertical finger moves over the WebView tell the reading direction instead; mostly horizontal moves belong to the pager. A scroll offset counts as minus a finger position.
function useChromeGestures({ shown, locked, show }: ChromeControl) {
  const touch = useRef({ x: 0, y: 0, anchor: 0 });
  const scroll = useRef<number | undefined>(undefined);
  const travel = (anchor: number, at: number) => {
    const next = nextChrome({ shown, anchor }, at);
    if (!locked && next.shown !== shown) show(next.shown);
    return next.anchor;
  };
  return {
    onTouchStart: ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => { touch.current = { x: pageX, y: pageY, anchor: pageY }; },
    onTouchMove: ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
      const start = touch.current;
      if (Math.abs(pageX - start.x) > Math.abs(pageY - start.y)) return;
      start.anchor = travel(start.anchor, pageY);
    },
    onScroll: ({ nativeEvent: { contentOffset } }: NativeSyntheticEvent<NativeScrollEvent>) => {
      scroll.current = travel(scroll.current ?? -contentOffset.y, -contentOffset.y);
    },
  };
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  message: { textAlign: 'center', fontSize: 15 },
  button: { fontSize: 15, fontWeight: '600' },
});
