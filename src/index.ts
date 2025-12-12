// YouTube Data API v3を使った配信履歴取得スクリプト
// 必要パッケージ: npm install dotenv
import 'dotenv/config';

interface VideoInfo {
  title: string;
  publishedAt: string;
  duration: string;
  videoId: string;
}

// 環境変数から取得
const API_KEY = process.env.YOUTUBE_API_KEY;
const CHANNEL_USERNAME = process.env.YOUTUBE_CHANNEL_USERNAME;

// 環境変数のチェック
if (!API_KEY || !CHANNEL_USERNAME) {
  console.error('エラー: .envファイルにYOUTUBE_API_KEYとYOUTUBE_CHANNEL_USERNAMEを設定してください');
  process.exit(1);
}

// ISO 8601形式の時間を「HH:MM:SS」に変換
function parseDuration(duration: string): string {
  const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return '00:00:00';
  
  const hours = parseInt(match[1] || '0');
  const minutes = parseInt(match[2] || '0');
  const seconds = parseInt(match[3] || '0');
  
  // HH:MM:SS形式にフォーマット（2桁でゼロパディング）
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

// 日付を「YYYY/MM/DD HH:MM」形式に変換
function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).replace(/\//g, '/');
}

// チャンネルIDを取得
async function getChannelId(username: string): Promise<string> {
  const url = `https://www.googleapis.com/youtube/v3/channels?part=id&forUsername=${username}&key=${API_KEY}`;
  
  try {
    const response = await fetch(url);
    const data = await response.json();
    
    if (data.items && data.items.length > 0) {
      return data.items[0].id;
    }
    
    // forUsernameで見つからない場合、カスタムURLで検索
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=id&type=channel&q=${username}&key=${API_KEY}`;
    const searchResponse = await fetch(searchUrl);
    const searchData = await searchResponse.json();
    
    if (searchData.items && searchData.items.length > 0) {
      return searchData.items[0].id.channelId;
    }
    
    throw new Error('チャンネルが見つかりませんでした');
  } catch (error) {
    console.error('チャンネルID取得エラー:', error);
    throw error;
  }
}

// 配信動画一覧を取得
async function getStreams(channelId: string, year: number = 2024): Promise<VideoInfo[]> {
  const videos: VideoInfo[] = [];
  let nextPageToken = '';
  
  // 年の開始日と終了日
  const startDate = new Date(year, 0, 1).toISOString();
  const endDate = new Date(year + 1, 0, 1).toISOString();
  
  do {
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=${channelId}&type=video&eventType=completed&publishedAfter=${startDate}&publishedBefore=${endDate}&maxResults=50&order=date${nextPageToken ? '&pageToken=' + nextPageToken : ''}&key=${API_KEY}`;
    
    try {
      const response = await fetch(searchUrl);
      const data = await response.json();
      
      if (data.error) {
        throw new Error(`API Error: ${data.error.message}`);
      }
      
      if (data.items && data.items.length > 0) {
        // 動画IDを取得
        const videoIds = data.items.map((item: any) => item.id.videoId).join(',');
        
        // 動画の詳細情報を取得（配信時間を含む）
        const videoUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,liveStreamingDetails&id=${videoIds}&key=${API_KEY}`;
        const videoResponse = await fetch(videoUrl);
        const videoData = await videoResponse.json();
        
        for (const video of videoData.items) {
          // ライブ配信だったものだけを抽出
          if (video.snippet.liveBroadcastContent === 'none' && video.liveStreamingDetails) {
            videos.push({
              title: video.snippet.title,
              publishedAt: video.liveStreamingDetails.actualStartTime || video.snippet.publishedAt,
              duration: parseDuration(video.contentDetails.duration),
              videoId: video.id
            });
          }
        }
      }
      
      nextPageToken = data.nextPageToken || '';
      
      // API制限を考慮して少し待機
      await new Promise(resolve => setTimeout(resolve, 100));
      
    } catch (error) {
      console.error('動画取得エラー:', error);
      throw error;
    }
    
  } while (nextPageToken);
  
  return videos;
}

// CSVとして出力
function exportToCSV(videos: VideoInfo[]): string {
  const header = '配信タイトル,配信日時,配信時間,動画ID,URL\n';
  const rows = videos.map(v => 
    `"${v.title.replace(/"/g, '""')}","${formatDate(v.publishedAt)}","${v.duration}","${v.videoId}","https://www.youtube.com/watch?v=${v.videoId}"`
  ).join('\n');
  
  return header + rows;
}

// メイン処理
async function main() {
  try {
    console.log('チャンネルIDを取得中...');
    const channelId = await getChannelId(CHANNEL_USERNAME);
    console.log(`チャンネルID: ${channelId}`);
    
    console.log('配信履歴を取得中...');
    const currentYear = new Date().getFullYear();
    const videos = await getStreams(channelId, currentYear);
    
    console.log(`${videos.length}件の配信が見つかりました`);
    
    // コンソールに表示
    console.table(videos.map(v => ({
      タイトル: v.title.substring(0, 50) + (v.title.length > 50 ? '...' : ''),
      配信日時: formatDate(v.publishedAt),
      配信時間: v.duration
    })));
    
    // CSV出力
    const csv = exportToCSV(videos);
    console.log('\n--- CSV形式 ---');
    console.log(csv);
    
    // Node.jsの場合、ファイルに保存
    // const fs = require('fs');
    // fs.writeFileSync('youtube_streams.csv', '\ufeff' + csv); // BOM付きUTF-8
    
  } catch (error) {
    console.error('エラーが発生しました:', error);
  }
}

// 実行
main();