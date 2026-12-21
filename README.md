# 棒球投球物理模擬器 · Baseball Pitching Simulator

互動式棒球投球物理模擬與分析網頁。球路由獨立的三維物理引擎以 **RK4** 積分牛頓運動方程式得到（重力、空氣阻力、Magnus 力、可選的接縫位移尾流 SSW），不使用任何預先設計的 Bézier 曲線或動畫。可自由調整投球參數、在好球帶上點選目標位置（反求出手角度）、同時比較多顆球路、分析參數敏感度，並匯入 Baseball Savant 的 Statcast 逐球 CSV 做軌跡重建與模型驗證。

技術：React + TypeScript + Vite、Three.js（WebGL）、Plotly.js（`plotly.js-basic-dist-min`）、Zustand、Vitest。

---

## 1. 啟動方式

需要 Node.js 20 以上。

```bash
npm install
npm run dev        # 開發伺服器 http://localhost:5173
```

其他指令：

```bash
npm run build      # 型別檢查 + 正式建置（輸出到 dist/）
npm run preview    # 預覽建置結果 http://localhost:4173
npm test           # 執行單元測試（Vitest）
npm run validate -- path/to/savant.csv --max 500   # 以真實 Statcast CSV 驗證物理模型（命令列）
```

---

## 2. 功能總覽

| 區域 | 內容 |
| --- | --- |
| 左側 | 球種預設（15 種）、投手慣用手、基本參數（球速、轉速、旋轉軸、有效旋轉、陀螺角、延伸）、出手位置／Arm Angle（連動或手動）、投球控制（手動出手角／目標位置）、進階物理參數 |
| 中央 | Three.js 三維場景：投手丘、本壘板、好球帶、可依 Arm Angle 變姿勢的簡化投手、有縫線並依真實轉速旋轉的棒球、真實積分得到的路徑、旋轉軸／重力／阻力／Magnus／SSW 向量、直線參考路徑與無旋轉球路；6 種視角；播放／暫停／重播／慢動作／速度／逐格／時間軸 |
| 右側 | 即時分析（出手／進壘／有效球速、飛行時間、反應時間、HB、IVB、總下墜、VAA、HAA、Plate X/Z、好球帶區域、轉數）與可點選的好球帶圖（可調上下緣、參考面、PNG 下載） |
| 下方 | 球路比較表、HB–IVB 散佈圖、Pitch Tunneling、敏感度分析、Statcast 資料（CSV 匯入／重建／驗證）、匯出與專案檔 |

另有深色／淺色主題與響應式版面；專案會自動儲存在瀏覽器 localStorage，並可匯出／匯入 JSON。

---

## 3. 座標系與符號約定

沿用 Statcast／PITCHf/x 座標：

- 原點：**本壘板後尖角**（地面）。
- **x**：向捕手右手邊（一壘側）為正。
- **y**：朝投手丘（center field）為正；球出手後沿 −y 飛行。
- **z**：向上為正。
- 投手板前緣距原點 **60 ft 6 in**；本壘板前緣在 y = 17 in。

Three.js 場景以 `(X, Y, Z) = (x, z, −y)` 對應（剛體旋轉，不鏡射）。**捕手視角**與場景預設看向 −Z 的相機一致（x 向右為螢幕右）；**投手視角**自動左右相反（捕手的右邊在投手的左邊）。

- 右投手出手點 x < 0（捕手左側）；臂側（arm-side）對右投手是 −x，手套側是 +x。
- 切換投手慣用手會**鏡射**出手位置、水平出手角與旋轉軸（旋轉軸是 pseudo-vector，α → 360° − α，陀螺角變號），得到完全鏡像的球路（有單元測試）。

**所有物理計算使用 SI（m、s、kg、rad、N）**；介面層才轉換為 mph、rpm、ft、in。`PitchParams` 以 SI 儲存（角度以度儲存），UI 與敏感度分析共用 `src/physics/params.ts` 的欄位登錄表做換算。

---

## 4. 物理模型

### 4.1 運動方程式

```
m · a = F_gravity + F_drag + F_Magnus + F_SSW   (+ F_knuckle，僅蝴蝶球模型)
F_gravity = −m g ẑ,  g = 9.80665 m/s²
F_drag    = −½ ρ C_D A |v_rel| v_rel
F_Magnus  =  ½ ρ C_L A |v_rel|² · unit(ω × v_rel)
F_SSW     =  ½ ρ C_SSW A |v|² · n̂            （近似模型，可選）
v_rel = v − v_wind,   A = π d²/4
```

- 積分：**RK4**，預設步長 1 ms；狀態包含位置、速度與累積旋轉角（供轉數計算與動畫）。終點以牛頓法調整最後一步的步長，使球心**恰好**落在參考平面 y = y_plane 上（不用插值假造終點）。
- 空氣密度：由氣溫、氣壓、相對濕度以濕空氣理想氣體模型計算（Buck 飽和水汽壓公式）；也可手動指定。
- 風：風速 + 風向，風向定義為「吹向」的方位，自 +y（center field）起算、俯視順時針。0° = 吹向外野（對投球是逆風）、180° = 吹向本壘（順風）、90° = 吹向一壘側。
- 轉速衰減：ω(t) = ω₀·exp(−k t)，預設 k = 0.04 s⁻¹（約 Nathan 所報告的 τ ≈ 25 s）；ω 的方向在空間中固定。

### 4.2 阻力與升力係數（依據與限制）

- **C_D = 0.35**（預設，可調）：投球速度範圍（Reynolds 數約 1.5–2.5×10⁵）的實驗值約 0.3–0.4。文獻：A. M. Nathan, *The effect of spin on the flight of a baseball*, Am. J. Phys. 76, 119 (2008)；Sawicki, Hubbard & Stronge, Am. J. Phys. 71, 1152 (2003)；R. Adair, *The Physics of Baseball*。本程式以常數 C_D 近似，未建模 drag crisis 與自旋對阻力的小幅影響。
- **C_L(S) = S / (0.4 + 2.32 S)**，其中 S = r·ω⊥ / |v_rel| 為旋轉參數、ω⊥ 為垂直於相對氣流的角速度分量。此為 Nathan (2008) 對風洞與球場資料的經驗擬合形式。另提供「固定 C_L」模式與 `Magnus 升力倍率`。
- **這些係數只是文獻的經驗值，本專案不宣稱它們「符合 Statcast」**。以預設值計算的 95 mph／2300 rpm／92% 有效旋轉四縫線速球 IVB 約 18 in，略高於聯盟平均四縫線速球（約 16 in），可用升力倍率校正。

### 4.3 旋轉：Spin Axis、有效旋轉、陀螺角

Statcast 的 `spin_axis` 只描述**有效（橫向）旋轉**在 x–z 平面內的二維方向，**180° = 純後旋，0°/360° = 純前旋**。因此必須搭配有效旋轉比例才能建立完整三維旋轉向量：

```
ω̂⊥ = cos α · e₁ + sin α · e₂          e₁ ≈ +x（捕手右），e₂ = v̂ × e₁ ≈ +z（向上）
ω   = S · ( cos γ · ω̂⊥ + sin γ · v̂ )   S = 總轉速，γ = 陀螺角
有效旋轉比例 e = cos γ                 （e 與 γ 為同一個狀態，互為函數，不會矛盾）
```

- α = 180° → ω ∥ −x̂ → Magnus 向上（後旋）；α = 0° → 向下（前旋）；α = 90° → 朝 +x 的側向力；α = 270° → 朝 −x。（有單元測試。）
- γ = 90°（純陀螺，ω ∥ v）→ ω × v = 0 → **基礎 Magnus 模型不產生升力**（測試）。飛行中 v 因重力偏轉數度而 ω 固定，才會出現與錯位角成正比的微小橫向分量，這是物理上正確的行為。
- 介面上拖動「有效旋轉」或「陀螺角」任一個，另一個都會同步更新。
- Savant 鐘面：每小時 30°，180° = 12:00，0° = 6:00（例：210° = 1:00）。

### 4.4 Extension、出手點與 Arm Angle

- 縱向出手座標只由 Extension 決定：`y_release = 60.5 ft − Extension`（不會重複計算）。
- **連動模式**：以肩膀（高度、距中心線的側偏）與手臂長度（正面平面投影）建立幾何：
  `x_rel = x_sh + out·L·cosθ`，`z_rel = z_sh + L·sinθ`（θ = Arm Angle；右投 out = −1，左投 +1）。出手高度與側向位置由 Arm Angle 推得。
- **手動模式**：直接設定出手高度與側向位置，Arm Angle 由同一幾何反推（僅顯示）。簡化投手模型的手臂即為「肩膀 → 出手點」，因此姿勢與數值一致。
- 預設肩高 4.4 ft、肩偏 0.15 ft、手臂 2.6 ft 為模擬預設值。

### 4.5 SSW 與蝴蝶球（近似模型，已標示）

- **SSW**：垂直於飛行方向、固定方向（可設角度）的力，強度為 ½ρAv² 的倍數；可選擇依陀螺比例 |ω·v̂|/|ω| 縮放。這只是**定性的唯象近似**，沒有 CFD／風洞等級的依據。
- **蝴蝶球**：獨立的經驗模型。低轉速時，縫線相對氣流的位置造成隨旋轉相位變化的側向力；本程式以「旋轉相位的有限傅立葉級數 + 種子」近似其係數，固定種子可重現。**不是第一原理**，結果僅供示意，也不假設「低轉速本身就足以重現蝴蝶球」。

---

## 5. 參數定義與範圍

範圍為模擬器預設操作範圍，**並非 MLB 官方上下限**；輸入框可輸入範圍外的值（會以橘色標示，仍依模型計算）。

| 參數 | 範圍 | 說明 |
| --- | --- | --- |
| 出手球速 | 50–110 mph | 出手瞬間的速率 |
| 轉速 | 0–4000 rpm | 總轉速（含陀螺成分） |
| Spin Axis | 0–360° | Statcast 定義，見 4.3 |
| 有效旋轉 / 陀螺角 | 0–100% / −90–90° | e = cos γ |
| Extension | 3–9 ft | 自投手板前緣 |
| 出手高度 / 側向位置 | 0.5–8 ft / −5–5 ft | 側向：捕手視角，右為正 |
| Arm Angle | −90–90° | 0° 側投、90° 過頂、負值下手 |
| 垂直出手角 | 水平 = 0，向上為正 | 目標模式下為輸出 |
| 水平出手角 | 朝 +x 為正 | 目標模式下為輸出 |
| 進階 | 空氣密度、氣溫、氣壓、濕度、風速、風向、C_D、升力倍率／固定 C_L、SSW 強度與方向、轉速衰減、質量、直徑、蝴蝶球振幅與種子 | 預設為標準值，皆可調 |

預設標準值：20 °C、101325 Pa、50% RH（ρ ≈ 1.20 kg/m³）、質量 0.1417 kg（5.0 oz）、直徑 2.9 in、C_D 0.35、g 9.80665 m/s²。

---

## 6. 分析指標定義

所有位置與位移都在**同一個本壘參考平面**計算（可選本壘板前緣 y = 17 in，或 2026 年起 Statcast 採用的中線 y = 8.5 in）。

- **Plate X / Plate Z**：球心抵達參考平面時的位置（x 右為正）。
- **HB**：有旋轉軌跡與「無旋轉軌跡」在參考平面上的 x 差；**IVB**：z 差。無旋轉軌跡 = 相同初始位置與速度向量，只受重力與空氣阻力（SSW、蝴蝶球力一併關閉）。因此 IVB 已排除重力，與 Savant `pfx` 的計算方式略有差異。
- **Total Vertical Drop**（含重力）：自初速方向直線路徑到進壘點的垂直落差；另顯示出手—進壘高度差與無旋轉落點。
- **VAA / HAA**：進壘點速度向量的垂直／水平角度（VAA 向下為負；HAA 朝 +x 為正）。
- **Velocity Loss** = 出手球速 − 進壘球速。
- **Effective Velocity**（簡化定義，非 Statcast 專有演算法）：出手球速 × (基準距離 ÷ 實際出手至本壘距離)，基準延伸 6.4 ft。此基準是以 2025-06-14 單日約 4,400 球的 Savant `effective_speed` 與 `release_extension` 線性擬合得到（約 6.41 ft，即約等於當日平均延伸），套用後與 Savant 欄位平均差 −0.01 mph（標準差 0.41 mph）。這是經驗擬合而非官方公式。
- **Batter Reaction Time**（簡化模型）：飛行時間 − 揮棒時間（預設 0.15 s）。
- **Strike Zone**：球任一部分觸及好球帶即判好球（球心 ±球半徑）；顯示 1–9 區或帶外 11–14 區。上下緣預設 3.5／1.5 ft 為示範值，可調。
- **轉數**：∫|ω|dt / 2π。

### 目標位置模式

在好球帶圖點選目標後，以牛頓法（有限差分 Jacobian＋回溯阻尼）調整**垂直與水平出手角**，使積分得到的球心在參考平面通過目標；殘差通常 < 0.1 mm。不會修改任何飛行曲線。

### 球路比較與 Pitch Tunneling

每顆球有獨立參數與顏色；可新增、複製、刪除，並同步播放。**隧道點**＝兩條路徑（以相同 y 距離比較）最後一次間距仍 ≤ 門檻（預設 3 in）的位置；另顯示決策點（預設距本壘 23.8 ft）的間距與剩餘時間、出手點差異、間距對時間／距離圖，以及 HB–IVB 散佈圖。

### 敏感度分析

任選一個自變數、範圍、樣本數／步長與輸出（可雙 Y 軸）；其他參數固定。預設固定出手角度，也可勾選「每點重新瞄準目標」。內建範例：Spin Rate vs IVB、Active Spin vs HB、Extension vs Flight Time、Velocity vs Drop、Spin Axis vs Movement、Arm Angle vs Pitch Location。

---

## 7. Baseball Savant / Statcast 整合

### 7.1 資料取得方式

本程式**不直接連線 Savant，也不內建任何真實球員資料**（沒有捏造數據）。請從 [Statcast Search](https://baseballsavant.mlb.com/statcast_search)（可依投手、球季篩選）下載逐球 CSV 後，在「Statcast 資料」分頁匯入。投手搜尋與球季選擇因此以「Savant 網站篩選 → 匯出 CSV → 匯入」代替。欄位說明：<https://baseballsavant.mlb.com/csv-docs>。另有「載入合成示範資料」按鈕，產生**由本模擬器自己算出、格式與 Statcast 相同的合成資料**（`player_name = SYNTHETIC`），只用於示範與測試，不是真實投球。

### 7.2 匯入檢查

解析器（`src/statcast/parse.ts`）會：

- 辨識欄位與別名（如 `release_spin` → `release_spin_rate`），列出缺少／多餘欄位與各欄缺失值數；
- 處理缺失值（空白、`null`、`NA`、`NaN` 一律當作缺失，不填補）；
- 依數值量級檢查單位（`pfx_*`、`plate_*` 預期為 ft，若判斷為 inch 則換算；`vx0..az` 預期 ft/s、ft/s²，若判斷為 m/s 則換算），並對球速、`release_pos_y`、延伸量級異常給出警告；
- 讀取 `game_year`／`game_date`，偵測年份差異。

預期欄位：`pitch_type, pitch_name, p_throws, release_speed, release_spin_rate, spin_axis, release_extension, release_pos_x/y/z, effective_speed, arm_angle, pfx_x, pfx_z, plate_x, plate_z, vx0, vy0, vz0, ax, ay, az, sz_top, sz_bot`。

### 7.3 2026 年 plate_x / plate_z 參考面

依 Savant csv-docs：**至 2025 年，`plate_x`、`plate_z` 在本壘板前緣（y = 17 in）；2026 年起改為本壘板中線（y = 8.5 in，與 ABS 好球帶對應）**。程式依 `game_year` 判斷每顆球的記錄平面（也可手動指定），並可用該球的軌跡把位置換算到任一平面再比較；模擬器介面的「位置參考面」切換也是同一概念。同一檔案同時含 2026 年前後資料時會出現警告。

### 7.4 兩個獨立模式

1. **Physics Simulation**：依可調物理參數積分球路。
2. **Statcast Reconstruction**：使用 Statcast 的 `vx0..vz0`（y = 50 ft 參考）與常數 `ax..az` 重建軌跡。**實測加速度已含重力、阻力與 Magnus 等所有作用力，因此重建模式不會再加入重力或 Magnus**（3D 場景只顯示實測總加速度向量）。可選擇軌跡錨點：通過出手點 `release_pos`，或通過記錄的 `plate_x/z`。

Statcast 資料加入球路時有兩個按鈕：「物理」（以該球的出手條件建立物理參數）與「重建」。頂部列的模式切換可在兩種模式間轉換同一顆球。

**有效旋轉推算**：Savant 逐球 CSV 沒有可直接使用的逐球有效旋轉，故由實測加速度中垂直於速度的分量反推 C_L，再以 Nathan C_L(S) 反解 S 與 ω⊥，得到「**模型隱含的**有效旋轉」。它依賴所選升力模型，不是 Savant 官方 active spin。

### 7.5 以資料驗證模擬

`npm run validate -- file.csv`，或介面中「以真實資料驗證物理模型」：對每顆球用 CSV 的出手條件做 RK4 積分到該球 plate 參考面，與 `plate_x/plate_z` 比較（RMS、中位數、95 百分位、平均偏差、依球種分組）；並檢查重建軌跡與記錄 plate 的差距，以及「隱含有效旋轉 > 100%」的比例（偏高代表升力模型低估）。

**注意其意義**：有效旋轉由同一筆實測加速度反推，因此這是**模型封閉性檢驗**（阻力、重力、積分、座標與單位是否自洽、常數加速度近似的影響），而不是對 C_L 係數的獨立驗證。

驗證結果見第 9 節。

---

## 8. 球種預設值的來源

15 個球種預設（四縫、兩縫、伸卡、卡特、滑球、橫掃、曲球、彈指曲球、變速、指叉、叉指、滑曲、螺旋、蝴蝶球、自訂）的球速、轉速、旋轉軸、有效旋轉與手臂角度，是依近年（約 2023–2025）MLB Statcast 各球種聯盟平均的**大致量級**整理並微調的「**模擬預設值**」，介面上也如此標示；**並非逐項查證的官方統計，也不代表任何球員**。球種預設只載入初始參數，飛行曲線完全由物理引擎計算。想使用真實資料請匯入 CSV。

參考頁面：[Pitch Movement](https://baseballsavant.mlb.com/pitch-movement)、[Active Spin](https://baseballsavant.mlb.com/leaderboard/active-spin)、[Spin Direction](https://baseballsavant.mlb.com/leaderboard/spin-direction-pitches)、[Arm Angle](https://baseballsavant.mlb.com/leaderboard/pitcher-arm-angles)、[CSV 文件](https://baseballsavant.mlb.com/csv-docs)、[Illinois Baseball Physics](https://baseball.physics.illinois.edu/)。

---

## 9. 測試與驗證結果

`npm test` 共 49 項測試（`tests/`；其中 2 項真實資料測試只在設定 `STATCAST_CSV` 時執行，否則略過，故預設為 47 項通過、2 項略過）：

- 無旋轉 → Magnus 力為零；
- 無阻力＋無旋轉 → 與拋體運動解析解一致（位置誤差 < 1e-9 m）；
- 後旋與前旋產生相反方向的垂直力；側旋方向；右投典型四縫球往臂側跑並上浮；
- 增加 Extension → 飛行距離與時間縮短；縱向出手座標 = 60.5 ft − Extension；
- 純陀螺旋轉 → 無升力；
- 不同時間步長收斂（RK4 四階：1 ms 與 0.05 ms 的終點差 < 0.01 mm）；
- 有效旋轉／陀螺角互換、旋轉向量分解還原、Arm Angle ↔ 出手點雙向一致、左右投鏡像、風向、空氣密度；
- 目標位置求解命中（< 0.1 mm）、各球種預設可模擬且方向合理；
- IVB/HB 定義、好球帶判定、轉數；敏感度分析單調性；Pitch Tunneling；
- CSV 解析（引號、BOM、缺失值、別名、單位）、2026 參考面、Statcast 重建（無額外分力）、匯出與專案檔往返；
- 以資料驗證流程（合成資料）；
- 真實 Statcast 資料（選用）：`STATCAST_CSV=檔案.csv npx vitest run tests/real-data.test.ts`。

### 9.1 合成資料驗證（流程驗證，非真實資料）

`npm run validate`（不帶檔案）用本模擬器自己產生並以「Statcast 式二次擬合」輸出的 200 球做測試：模擬 vs 記錄 plate 位置 RMS ≈ 1.7 in（中位數 ≈ 0.9 in），重建（出手點錨定）vs 記錄 RMS ≈ 0.35 in。這只說明「常數加速度擬合」與「由平均加速度反推有效旋轉」帶來的近似誤差在 1–3 in 量級（低速曲球類最大），**不是**對真實比賽資料的結果。

### 9.2 真實 Statcast 資料驗證

以 Baseball Savant 下載的兩個**單日**全聯盟資料（2025-06-14 與 2026-06-13，各約 4,400 球）檢驗。資料受 MLB 版權保護，**不隨專案散布**；請自行下載後以 `npm run validate -- 檔案.csv` 重現（加 `--implied-axis` 為「由加速度反推軸向」模式）。以下為單日樣本結果，不代表全季或所有球員。

| 檢驗項目 | 2025-06-14 | 2026-06-13 |
| --- | --- | --- |
| Statcast 重建（出手點錨定，y = 50 ft 參考）vs 記錄 plate 位置 RMS | 0.05 in | 0.05 in |
| 參考面判斷：前緣（17 in）／中線（8.5 in）的重建 RMS | 前緣 0.05 / 中線 1.13 in | 前緣 1.07 / 中線 0.05 in |
| 物理模擬（使用 CSV 的 `spin_axis`）vs 記錄 plate 位置 RMS | 約 5.1 in | 約 4.6 in |
| 物理模擬（軸向由實測加速度反推）RMS／中位數 | 1.34 in／約 0.9–1.0 in | 1.31 in／約 0.9–1.0 in |
| 反推軸向模式的平均偏差（x, z） | (0.3, −0.5) in | (0.16, −0.66) in |

重點發現：

1. **參考面**：2025 資料與前緣 y = 17 in 一致，2026 資料與中線 y = 8.5 in 一致，從資料上驗證了 2026 年 plate 參考面變更，也驗證了「常數加速度、y = 50 ft 參考」的座標與單位處理。
2. **使用 CSV 回報的 `spin_axis` 時誤差較大**（約 4.6–5.1 in），以伸卡、變速、指叉與橫掃球最差（這類球路 Savant 的 spin axis 與實際運動方向差距大，與 SSW／縫線效應相符）。逐球種的「回報軸向與反推軸向」平均差：四縫約 9°，伸卡約 22°，變速約 19°，卡特／滑球／指叉約 28–37°。這是本模型（僅有 Magnus ＋ 選用的 SSW 常數項）的**真實限制**，不是程式錯誤。
3. **反推軸向後**的誤差依球種：四縫 0.42–0.50 in，伸卡 0.75–0.91 in，變速 0.95–1.11 in，指叉 1.07–1.14 in，卡特 1.3–1.4 in，滑球／曲球／彈指曲球約 2 in。這是**封閉性檢驗**：有效旋轉是由同一筆實測加速度反推，因此只能說明阻力、重力、積分、座標與單位自洽，不能獨立驗證 C_L。
4. **升力係數的觀察**：以預設 Nathan C_L 反推，四縫的隱含有效旋轉中位數約 60–65%，且分布很寬（p90／p99 可超過 100%），即便把 `liftScale` 降到 0.9 仍有相當比例超過 100%。這暗示 Nathan 2008 的 C_L 相對 Statcast 可能偏高約 10%，但 CSV 沒有 `active_spin` 欄位，**無法獨立校準**；需要時請用 `liftScale` 自行調整。
5. **分析指標與 Savant 欄位的差異**（2025 資料前 2,500 球，平均差／標準差）：出手球速 −0.02／0.07 mph；HB 與 `pfx_x` 0.00／0.18 in；IVB 與 `pfx_z` −0.87／0.39 in（本程式 IVB 為相對於「同初速、無旋轉」軌跡，與 Savant 的 pfx 基準不同，系統性差約 0.9 in）；有效球速（基準延伸 6.4 ft）−0.01／0.41 mph。**Total Vertical Drop 與 `api_break_z_with_gravity` 不可比較**（平均差約 27 in，定義與基準線不同），請勿互相對照。

---

## 10. 專案結構

```
src/
  physics/      物理引擎與分析（與 UI 完全獨立）
    engine.ts       RK4 積分、力的計算          aero.ts / atmosphere.ts  C_L、空氣密度
    spin.ts         旋轉向量、有效旋轉/陀螺角    release.ts  Extension / Arm Angle 幾何
    params.ts       Pitch Parameter Manager（欄位登錄、單位、一致性）
    solver.ts       Trajectory Solver（目標位置反求）
    analysis.ts     Analytics Engine（HB/IVB/VAA/HAA/好球帶…）
    sensitivity.ts  tunneling.ts  pitchTypes.ts  knuckle.ts  export.ts
  statcast/     Statcast Data Parser：csv.ts parse.ts reconstruct.ts validate.ts synthetic.ts
  state/        Comparison Manager（store.ts）、compute.ts（結果快取）、playback.ts
  render/       3D Renderer：SceneController.ts field.ts ball.ts pitcher.ts
  ui/           React 元件
tests/          Vitest 測試
scripts/        validate-statcast.ts
```

---

## 11. 模型限制

- 常數 C_D、經驗 C_L（Nathan 2008）；不含 drag crisis、自旋對阻力、縫線方位對阻力/升力的依賴，也不含球的進動與章動（ω 方向在空間中固定，僅大小衰減）。
- SSW 與蝴蝶球為唯象近似，沒有第一原理依據；蝴蝶球為隨機種子決定的示意。
- 簡化投手模型只是示意姿勢，不是動作捕捉或生物力學模型。
- 「有效球速」「打者反應時間」為本程式的簡化定義；有效球速基準延伸 6.4 ft 為單日資料的經驗擬合。
- Statcast 的 9 參數擬合是常數加速度近似；本程式的重建只能達到該近似的精度。
- 球種預設值為模擬預設值，不是官方統計。
- 沒有連線 Savant 的投手搜尋／球季選擇功能（以 CSV 匯入替代）。
- 模型隱含有效旋轉會把升力模型誤差吸收進去，不應當作 Savant active spin 使用。
- 真實資料驗證只使用兩個單日樣本；使用 CSV 回報軸向時，伸卡、變速、指叉、橫掃等球路誤差可達數吋（見 9.2）。

---

## 授權

見 [LICENSE](LICENSE)。MLB、Statcast、Baseball Savant 為其各自所有者之商標；本專案與 MLB 無關。
