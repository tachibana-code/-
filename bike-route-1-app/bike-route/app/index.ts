// バックグラウンド位置情報タスクはアプリ起動時(画面がなくても)に登録されている必要があるため、
// ルーターより先に読み込む。
import './src/recording/locationTask';
import 'expo-router/entry';
