// 位置情報の取得への同意(詳細設計書 18.3 / 未確定事項 D07)。
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { ApiError, api, getApiUrl, setApiUrl } from '@/api/client';
import { Button, C, Card, Note } from '@/components/ui';
import { kvSet } from '@/storage/db';
import { startSyncLoop } from '@/recording/sync';

const CONSENT_VERSION = '2026-10';

export default function Consent() {
  const [research, setResearch] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getApiUrl().then(setUrl);
  }, []);

  const agree = async () => {
    setBusy(true);
    setError(null);
    try {
      await setApiUrl(url.trim());
      await api('/me/consent', { method: 'PUT', body: { consent_version: CONSENT_VERSION, research } });
      await kvSet('consented_version', CONSENT_VERSION);
      await kvSet('research_consent', research ? '1' : '0');
      startSyncLoop();
      router.replace('/');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '登録できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Text style={styles.h1}>あなたの走り方に合った道を選びます</Text>
      <Card>
        <Text style={styles.h2}>位置情報の取り扱い</Text>
        <Text style={styles.p}>
          走行中の位置・速度・時刻を記録し、坂ごとのあなたの速さと、信号ごとの待ち時間を計算します。
          {'\n\n'}・走行の生データは90日、走行の要約と疲労度は365日保存します。
          {'\n'}・ほかの利用者があなたの走行を見ることはできません。
          {'\n'}・走行は履歴画面からいつでも削除できます。
        </Text>
      </Card>
      <Card>
        <View style={styles.switchRow}>
          <Text style={[styles.p, { flex: 1 }]}>研究への利用にも同意する(識別子と自宅付近の軌跡は除いて集計します)</Text>
          <Switch value={research} onValueChange={setResearch} trackColor={{ true: C.accent }} />
        </View>
      </Card>
      <Card>
        <Text style={styles.h2}>サーバーURL</Text>
        <TextInput
          style={styles.input}
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="http://192.168.0.10:8000"
        />
      </Card>
      {error && <Note kind="error">{error}</Note>}
      <Button title="同意してはじめる" onPress={agree} loading={busy} disabled={!url.trim()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 12 },
  h1: { fontSize: 22, fontWeight: '800', color: C.text, marginVertical: 8 },
  h2: { fontSize: 16, fontWeight: '700', color: C.text, marginBottom: 6 },
  p: { fontSize: 14, color: C.text, lineHeight: 21 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 10, fontSize: 15, color: C.text },
});
