// S07 研究モード・機器設定: 外付け速度メーター(BLE)のペアリング、車輪周長、計測確認、サーバーURL。
// 機器が未接続でもGPS記録は続ける。一般モードではメーター関連を表示しない。
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { getApiUrl, setApiUrl } from '@/api/client';
import { Button, C, Card, Note, Row } from '@/components/ui';
import { dateTime, speed } from '@/lib/format';
import { connectMeter, disconnectMeter, onMeter, scanMeters, setWheelCircumference, type MeterReading } from '@/recording/meter';
import { kvGet, kvSet } from '@/storage/db';

export default function Meter() {
  const [research, setResearch] = useState(false);
  const [wheel, setWheel] = useState('2105');
  const [calibratedAt, setCalibratedAt] = useState<string | null>(null);
  const [found, setFound] = useState<{ id: string; name: string }[]>([]);
  const [scanning, setScanning] = useState(false);
  const [meter, setMeter] = useState<{ r: MeterReading | null; connected: boolean }>({ r: null, connected: false });
  const [meterName, setMeterName] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [message, setMessage] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      setResearch((await kvGet('research_mode')) === '1');
      const w = await kvGet('wheel_mm');
      if (w) setWheel(w);
      setCalibratedAt(await kvGet('wheel_calibrated_at'));
      setMeterName(await kvGet('meter_name'));
      setUrl(await getApiUrl());
    })();
    return onMeter((r, connected) => setMeter({ r, connected }));
  }, []);

  const toggleResearch = async (v: boolean) => {
    setResearch(v);
    await kvSet('research_mode', v ? '1' : '0');
    if (!v) await disconnectMeter();
  };

  const saveWheel = async () => {
    const mm = Number(wheel);
    if (!Number.isInteger(mm) || mm < 500 || mm > 3000) {
      setMessage({ kind: 'error', text: '車輪周長は500〜3000mmの整数で入力してください。' });
      return;
    }
    const at = new Date().toISOString();
    await kvSet('wheel_mm', String(mm));
    await kvSet('wheel_calibrated_at', at);
    setWheelCircumference(mm);
    setCalibratedAt(at);
    setMessage({ kind: 'info', text: '車輪周長を保存しました。' });
  };

  const scan = async () => {
    setFound([]);
    setMessage(null);
    setScanning(true);
    try {
      await scanMeters((d) => setFound((cur) => [...cur, d]));
      setTimeout(() => setScanning(false), 15000);
    } catch (e) {
      setScanning(false);
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'スキャンできませんでした。' });
    }
  };

  const connect = async (id: string) => {
    try {
      setWheelCircumference(Number(wheel));
      const name = await connectMeter(id);
      await kvSet('meter_id', id);
      await kvSet('meter_name', name);
      setMeterName(name);
      setScanning(false);
      setMessage({ kind: 'info', text: `${name} に接続しました。ペダルを回して速度が出るか確認してください。` });
    } catch {
      setMessage({ kind: 'error', text: '接続できませんでした。機器の電源と距離を確認してください。' });
    }
  };

  const saveUrl = async () => {
    await setApiUrl(url.trim());
    setMessage({ kind: 'info', text: 'サーバーURLを保存しました。' });
  };

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Card>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.h2}>研究モード</Text>
            <Text style={styles.sub}>外付け速度メーターとスマホGPSを同時に記録して、精度を比べます。</Text>
          </View>
          <Switch value={research} onValueChange={toggleResearch} trackColor={{ true: C.accent }} />
        </View>
      </Card>

      {research && (
        <>
          <Card>
            <Text style={styles.h2}>速度メーター(Bluetooth)</Text>
            <Row label="接続状態" value={meter.connected ? `接続中 ${meterName ?? ''}` : '未接続'} />
            {meter.connected && <Row label="計測確認" value={speed(meter.r?.speedKmh)} />}
            <Text style={styles.sub}>
              Bluetoothの速度センサー(Cycling Speed and Cadence)に対応。ANT+専用の機器は使えません。未接続でもGPSだけで記録できます。
            </Text>
            <View style={styles.buttons}>
              <Button title={scanning ? '探しています…' : '機器を探す'} kind="secondary" onPress={scan} disabled={scanning} style={{ flex: 1 }} />
              {meter.connected && <Button title="切断" kind="secondary" onPress={disconnectMeter} style={{ flex: 1 }} />}
            </View>
            {found.map((d) => (
              <Button key={d.id} title={`${d.name} に接続`} onPress={() => connect(d.id)} style={{ marginTop: 8 }} />
            ))}
          </Card>
          <Card>
            <Text style={styles.h2}>車輪周長</Text>
            <TextInput style={styles.input} value={wheel} onChangeText={setWheel} keyboardType="number-pad" maxLength={4} />
            <Text style={styles.sub}>mm(例: 700x25C ≒ 2105、26x1.95 ≒ 2050)。{calibratedAt ? `校正日 ${dateTime(calibratedAt)}` : ''}</Text>
            <Button title="保存" kind="secondary" onPress={saveWheel} style={{ marginTop: 8 }} />
          </Card>
        </>
      )}

      <Card>
        <Text style={styles.h2}>サーバーURL</Text>
        <TextInput style={styles.input} value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Button title="保存" kind="secondary" onPress={saveUrl} style={{ marginTop: 8 }} />
      </Card>
      {message && <Note kind={message.kind}>{message.text}</Note>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 12 },
  h2: { fontSize: 16, fontWeight: '800', color: C.text, marginBottom: 6 },
  sub: { fontSize: 12, color: C.sub, lineHeight: 17, marginTop: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 10 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 10, fontSize: 16, color: C.text },
});
