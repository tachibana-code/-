import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { C } from '@/components/ui';
import { setWheelCircumference } from '@/recording/meter';
import { detectInterrupted } from '@/recording/recorder';
import { requestSync, startSyncLoop } from '@/recording/sync';
import { kvGet } from '@/storage/db';

export default function RootLayout() {
  useEffect(() => {
    let stopLoop: (() => void) | null = null;
    (async () => {
      if ((await kvGet('consented_version')) === null) {
        router.replace('/consent');
        return;
      }
      const wheel = Number((await kvGet('wheel_mm')) ?? '0');
      if (wheel >= 500 && wheel <= 3000) setWheelCircumference(wheel);
      await detectInterrupted();
      stopLoop = startSyncLoop();
    })();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') requestSync();
    });
    return () => {
      stopLoop?.();
      sub.remove();
    };
  }, []);

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.bg },
          headerShadowVisible: false,
          headerTintColor: C.text,
          contentStyle: { backgroundColor: C.bg },
          headerBackTitle: '戻る',
        }}
      >
        <Stack.Screen name="index" options={{ title: 'じてんしゃルート' }} />
        <Stack.Screen name="consent" options={{ title: 'はじめに', headerBackVisible: false, gestureEnabled: false }} />
        <Stack.Screen name="search" options={{ title: 'ルート検索' }} />
        <Stack.Screen name="spots" options={{ title: '立ち寄りスポット' }} />
        <Stack.Screen name="compare" options={{ title: '3ルート比較' }} />
        <Stack.Screen name="nav" options={{ title: '走行中', headerBackVisible: false, gestureEnabled: false }} />
        <Stack.Screen name="finish" options={{ title: '走行終了', headerBackVisible: false, gestureEnabled: false }} />
        <Stack.Screen name="history/index" options={{ title: '走行履歴と個人モデル' }} />
        <Stack.Screen name="history/[id]" options={{ title: '走行の詳細' }} />
        <Stack.Screen name="meter" options={{ title: '研究モード・機器設定' }} />
      </Stack>
    </>
  );
}
