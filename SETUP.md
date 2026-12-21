# 上線步驟

後台的選單名稱可能會改版，找不到時把畫面貼給我。

## 1. Supabase（資料庫）
1. 到 https://supabase.com 註冊並建立一個專案。
2. 打開 SQL Editor，貼上 `supabase.sql` 的全部內容後執行。
3. 在專案的 API Keys / Connect 頁面找到 **Project URL** 和 **publishable（或 anon）key**，填進 `config.js`。
   這兩個可以公開。**secret / service_role key 不要放進任何檔案。**

## 2. GitHub Pages（網頁主機）
1. 在 GitHub 建一個公開的 repository，例如 `playlist-share`。
2. 上傳 `index.html`、`style.css`、`app.js`、`config.js`。
3. Settings → Pages → Source 選 **Deploy from a branch**，分支 `main`、資料夾 `/ (root)`。
4. 等幾分鐘，網址會是 `https://你的帳號.github.io/playlist-share/`。

## 3. 開啟匿名登入
Supabase → Authentication → Sign In / Providers：
- 開啟 **Allow anonymous sign-ins**。
- 關掉 **Email** 登入（這個網站用不到）。

使用者不會看到登入畫面。清除瀏覽器資料或換裝置後，就無法刪除以前分享的歌單，需要你在後台刪。
如果被洗版，可以在 Authentication 的 Attack Protection 加上 CAPTCHA（需要另外改網頁程式）。

## 4. 檢查
- 打開網頁可以看到歌單。
- 不用登入就能分享，重新整理後還在，自己的歌單有「刪除」按鈕。
- 用無痕視窗打開，看不到別人歌單的「刪除」按鈕。
