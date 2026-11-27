// 地図表示(Leaflet + OpenStreetMapタイルをWebViewで表示)。
import { useEffect, useMemo, useRef, type ComponentType, type Ref } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

// 型定義上は関数コンポーネントだが、実体はrefで injectJavaScript を公開している
type WebViewHandle = { injectJavaScript: (script: string) => void };
const MapWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

export type MapLine = { id: string; coordinates: [number, number][]; color: string; weight?: number; dashed?: boolean };
export type MapMarker = { id: string; lat: number; lon: number; label: string; color?: string };

type Props = {
  lines?: MapLine[];
  markers?: MapMarker[];
  current?: { lat: number; lon: number } | null;
  follow?: boolean;
  onPress?: (lat: number, lon: number) => void;
  onLinePress?: (id: string) => void;
  style?: ViewStyle;
};

const HTML = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#map{height:100%;margin:0}.lbl{background:#fff;border:1px solid #333;border-radius:4px;padding:1px 4px;font:12px sans-serif;white-space:nowrap}</style>
</head><body><div id="map"></div><script>
var map = L.map('map', {zoomControl:false}).setView([34.6708, 133.7469], 14);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19,
  attribution:'&copy; OpenStreetMap contributors | 標高: 国土地理院'}).addTo(map);
var lineLayer = L.layerGroup().addTo(map), markerLayer = L.layerGroup().addTo(map), me = null, fitted = '';
function send(o){ window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
map.on('click', function(e){ send({type:'press', lat:e.latlng.lat, lon:e.latlng.lng}); });
window.update = function(s){
  lineLayer.clearLayers(); markerLayer.clearLayers();
  var bounds = [];
  (s.lines||[]).forEach(function(l){
    var ll = l.coordinates.map(function(c){ return [c[1], c[0]]; });
    var pl = L.polyline(ll, {color:l.color, weight:l.weight||5, opacity:0.9, dashArray:l.dashed?'6 8':null}).addTo(lineLayer);
    pl.on('click', function(ev){ L.DomEvent.stopPropagation(ev); send({type:'line', id:l.id}); });
    bounds = bounds.concat(ll);
  });
  (s.markers||[]).forEach(function(m){
    L.circleMarker([m.lat, m.lon], {radius:7, color:'#fff', weight:2, fillColor:m.color||'#d33', fillOpacity:1}).addTo(markerLayer)
      .bindTooltip(m.label, {permanent:true, direction:'top', className:'lbl', offset:[0,-6]});
    bounds.push([m.lat, m.lon]);
  });
  if (s.current) {
    if (!me) me = L.circleMarker([s.current.lat, s.current.lon], {radius:8, color:'#fff', weight:3, fillColor:'#1a73e8', fillOpacity:1}).addTo(map);
    else me.setLatLng([s.current.lat, s.current.lon]);
    if (s.follow) map.panTo([s.current.lat, s.current.lon]);
  }
  var key = JSON.stringify(bounds.length ? [bounds[0], bounds[bounds.length-1], bounds.length] : []);
  if (bounds.length > 1 && key !== fitted && !s.follow) { map.fitBounds(bounds, {padding:[30,30]}); fitted = key; }
  else if (bounds.length === 1 && key !== fitted && !s.follow) { map.setView(bounds[0], 15); fitted = key; }
};
send({type:'ready'});
</script></body></html>`;

export function RouteMap({ lines = [], markers = [], current = null, follow = false, onPress, onLinePress, style }: Props) {
  const ref = useRef<WebViewHandle>(null);
  const ready = useRef(false);
  const payload = useMemo(() => JSON.stringify({ lines, markers, current, follow }), [lines, markers, current, follow]);
  const latest = useRef(payload);
  latest.current = payload;

  useEffect(() => {
    if (ready.current) ref.current?.injectJavaScript(`window.update(${payload}); true;`);
  }, [payload]);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data);
      if (msg.type === 'ready') {
        ready.current = true;
        ref.current?.injectJavaScript(`window.update(${latest.current}); true;`);
      } else if (msg.type === 'press') onPress?.(msg.lat, msg.lon);
      else if (msg.type === 'line') onLinePress?.(msg.id);
    } catch {
      // 地図からの不正なメッセージは無視
    }
  };

  return (
    <View style={[styles.wrap, style]}>
      <MapWebView
        ref={ref}
        source={{ html: HTML, baseUrl: 'https://localhost/' }}
        originWhitelist={['*']}
        onMessage={onMessage}
        javaScriptEnabled
        style={styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', backgroundColor: '#e8eef2' },
  web: { flex: 1, backgroundColor: 'transparent' },
});
