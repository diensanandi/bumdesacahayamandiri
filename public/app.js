(function () {
  "use strict";

  const MONTHS = [
    "Januari", "Pebruari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "Nopember", "Desember"
  ];
  const STORAGE_KEY = "bumdes_cahaya_mandiri_v1";

  let state = null;
  let currentYear = "2026";
  let currentMonth = 1;
  let currentTab = "bku";
  let currentFundKey = "labaDesa";
  let currentReport = "rekap";

  const $ = (id) => document.getElementById(id);

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function fmtRp(val) {
    const n = Number(val) || 0;
    return new Intl.NumberFormat("id-ID", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }).format(n);
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function uid(prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  }

  function setSaveBadge(text, isWarn) {
    const el = $("saveBadge");
    if (!el) return;
    el.textContent = text;
    el.style.background = isWarn ? "rgba(180,83,9,0.85)" : "rgba(255,255,255,0.2)";
  }

  async function loadData() {
    let loaded = null;
    try {
      const res = await fetch("/api/data", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && !data.empty && data.years) {
          loaded = data;
          setSaveBadge("Tersimpan di PC", false);
        }
      }
    } catch (_) {
      // Fallback ke localStorage bila dibuka langsung tanpa server
    }

    if (!loaded) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.years) {
            loaded = parsed;
            setSaveBadge("Mode Browser", false);
          }
        }
      } catch (_) {}
    }

    if (!loaded) {
      loaded = clone(window.BUMDES_SEED);
      state = loaded;
      await saveData(true);
    } else {
      state = loaded;
    }

    const years = Object.keys(state.years).sort();
    if (years.length && !state.years[currentYear]) {
      currentYear = years[years.length - 1];
    }
  }

  async function saveData(silent) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}

    try {
      const res = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state)
      });
      if (res.ok) {
        setSaveBadge(silent ? "Tersimpan di PC" : "Tersimpan (" + new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) + ")", false);
        return;
      }
    } catch (_) {}
    setSaveBadge("Tersimpan di Browser", true);
  }

  function getYearObj(y) {
    const yr = y || currentYear;
    if (!state.years[yr]) {
      state.years[yr] = { saldoAwalTahun: 0, modalUsahaAwal: 0, piutang: 0, utang: 0, months: {} };
    }
    return state.years[yr];
  }

  function getMonthObj(m, y) {
    const yrObj = getYearObj(y);
    const key = String(m || currentMonth);
    if (!yrObj.months[key]) {
      yrObj.months[key] = { tanggalTutup: "", hariTutup: "", transactions: [] };
    }
    return yrObj.months[key];
  }

  function calcMonthSummary(m, y) {
    const yrObj = getYearObj(y);
    let saldoAwal = Number(yrObj.saldoAwalTahun) || 0;
    for (let i = 1; i < m; i++) {
      const prev = getMonthObj(i, y);
      const txs = prev.transactions || [];
      let d = 0, k = 0;
      for (const t of txs) {
        if (t.tipe === "M") d += Number(t.jumlah) || 0;
        else k += Number(t.jumlah) || 0;
      }
      saldoAwal = saldoAwal + d - k;
    }

    const mObj = getMonthObj(m, y);
    const txs = (mObj.transactions || []).slice().sort((a, b) => (Number(a.tanggal) || 0) - (Number(b.tanggal) || 0));
    let totalDebet = 0;
    let totalKredit = 0;
    for (const t of txs) {
      if (t.tipe === "M") totalDebet += Number(t.jumlah) || 0;
      else totalKredit += Number(t.jumlah) || 0;
    }
    const jumlahPenerimaan = saldoAwal + totalDebet;
    const saldoAkhir = jumlahPenerimaan - totalKredit;
    return { saldoAwal, totalDebet, totalKredit, jumlahPenerimaan, saldoAkhir, txs, mObj };
  }

  function suggestNoBku(tipe) {
    const mObj = getMonthObj(currentMonth);
    const count = (mObj.transactions || []).filter((t) => t.tipe === tipe).length + 1;
    return count + "/" + tipe;
  }

  function populatePeriodSelectors() {
    const selYear = $("selYear");
    const years = Object.keys(state.years).sort();
    selYear.innerHTML = years.map((y) => `<option value="${y}" ${y === currentYear ? "selected" : ""}>${y}</option>`).join("");

    const selMonth = $("selMonth");
    selMonth.innerHTML = MONTHS.map((name, idx) => `<option value="${idx + 1}" ${idx + 1 === currentMonth ? "selected" : ""}>${name}</option>`).join("");

    $("hdrBumdes").textContent = (state.profile.namaBumdes || "BUMDES") + " " + (state.profile.subNama || "");
    $("hdrSub").textContent = "Desa " + (state.profile.desa || "") + " — Pembukuan Kas, Bagi Hasil, Aset & Laporan Keuangan";
  }

  function renderBku() {
    const info = calcMonthSummary(currentMonth);
    const monthName = MONTHS[currentMonth - 1];
    const prof = state.profile;

    $("bkuSummaryCards").innerHTML = `
      <div class="stat-card">
        <div class="label">Saldo Awal (${monthName})</div>
        <div class="value">Rp ${fmtRp(info.saldoAwal)}</div>
      </div>
      <div class="stat-card green">
        <div class="label">Pemasukan Bulan Ini</div>
        <div class="value">Rp ${fmtRp(info.totalDebet)}</div>
      </div>
      <div class="stat-card red">
        <div class="label">Pengeluaran Bulan Ini</div>
        <div class="value">Rp ${fmtRp(info.totalKredit)}</div>
      </div>
      <div class="stat-card blue">
        <div class="label">Saldo Akhir Kas</div>
        <div class="value">Rp ${fmtRp(info.saldoAkhir)}</div>
      </div>
    `;

    $("bkuDocOrg").textContent = `${prof.namaBumdes} ${prof.subNama}`;
    $("bkuDocPeriod").textContent = `TAHUN ${currentYear} — BULAN ${monthName.toUpperCase()}`;

    const tbody = $("bkuTableBody");
    let rowsHtml = `
      <tr class="saldo-row">
        <td class="center">-</td>
        <td class="center">-</td>
        <td>${currentMonth === 1 ? "Saldo Kas Tahun Lalu" : "Saldo Kas Bulan Lalu"}</td>
        <td class="center">-</td>
        <td class="num">${fmtRp(info.saldoAwal)}</td>
        <td class="num">-</td>
        <td>Saldo Awal</td>
        <td class="action-col"></td>
      </tr>
    `;

    if (info.txs.length === 0) {
      rowsHtml += `<tr><td colspan="8" class="center" style="color:#64748b; padding:18px;">Belum ada transaksi pada bulan ${monthName} ${currentYear}. Gunakan form di atas untuk menambah transaksi.</td></tr>`;
    } else {
      info.txs.forEach((t, idx) => {
        const isIn = t.tipe === "M";
        const ket = t.keterangan ? `${t.kategori} — ${t.keterangan}` : (t.kategori || "");
        rowsHtml += `
          <tr>
            <td class="center">${idx + 1}</td>
            <td class="center">${esc(t.tanggal)}</td>
            <td>${esc(t.uraian)}</td>
            <td class="center"><span class="badge ${isIn ? "badge-in" : "badge-out"}">${esc(t.noBku)}</span></td>
            <td class="num">${isIn ? fmtRp(t.jumlah) : ""}</td>
            <td class="num">${!isIn ? fmtRp(t.jumlah) : ""}</td>
            <td><span class="badge badge-cat">${esc(ket)}</span></td>
            <td class="center action-col">
              <button type="button" class="btn btn-sm" data-edit-tx="${esc(t.id)}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger" data-del-tx="${esc(t.id)}">Hapus</button>
            </td>
          </tr>
        `;
      });
    }

    rowsHtml += `
      <tr class="total-row">
        <td colspan="4" class="center">Jumlah Akhir Bulan</td>
        <td class="num">Rp ${fmtRp(info.jumlahPenerimaan)}</td>
        <td class="num">Rp ${fmtRp(info.totalKredit)}</td>
        <td colspan="2"></td>
      </tr>
    `;
    tbody.innerHTML = rowsHtml;

    const tglTutup = info.mObj.tanggalTutup || `Akhir Bulan ${monthName} ${currentYear}`;
    const hariTutup = info.mObj.hariTutup || `akhir bulan ${monthName} Tahun ${currentYear}`;

    $("bkuClosingBox").innerHTML = `
      <p style="margin:0 0 8px;">Pada hari ini <strong>${esc(hariTutup)}</strong>, buku kas ditutup dengan posisi sebagai berikut:</p>
      <div class="closing-summary">
        <table>
          <tr><td>Jumlah Penerimaan</td><td>:</td><td class="num"><strong>Rp ${fmtRp(info.jumlahPenerimaan)}</strong></td></tr>
          <tr><td>Jumlah Pengeluaran</td><td>:</td><td class="num"><strong>Rp ${fmtRp(info.totalKredit)}</strong></td></tr>
          <tr><td>Saldo Akhir</td><td>:</td><td class="num"><strong>Rp ${fmtRp(info.saldoAkhir)}</strong></td></tr>
        </table>
      </div>
      <div class="sign-grid">
        <div>
          <p style="margin:0;">Mengetahui,</p>
          <p style="margin:0; font-weight:600;">Direktur BUMDes</p>
          <div class="sign-space"></div>
          <p style="margin:0; font-weight:700; text-decoration:underline;">${esc(prof.direktur)}</p>
        </div>
        <div>
          <p style="margin:0;">${esc(prof.desa)}, ${esc(tglTutup)}</p>
          <p style="margin:0; font-weight:600;">Bendahara,</p>
          <div class="sign-space"></div>
          <p style="margin:0; font-weight:700; text-decoration:underline;">${esc(prof.bendahara)}</p>
        </div>
      </div>
    `;

    if (!$("txEditId").value) {
      $("txNoBku").value = suggestNoBku($("txTipe").value);
    }
  }

  function resetTxForm() {
    $("txEditId").value = "";
    $("bkuFormTitle").textContent = "Tambah Transaksi BKU";
    $("btnSaveTx").textContent = "Simpan Transaksi";
    $("btnCancelEditTx").classList.add("hidden");
    $("txUraian").value = "";
    $("txJumlah").value = "";
    $("txKet").value = "";
    $("txNoBku").value = suggestNoBku($("txTipe").value);
  }

  // ---- TAB 2: BAGI HASIL & HONOR ----
  function pullBagiHasilFromBku() {
    const info = calcMonthSummary(currentMonth);
    let galon = 0, bpspam = 0, cup = 0, wifi = 0, beban = 0;
    for (const t of info.txs) {
      if (t.tipe !== "M") continue;
      const val = Number(t.jumlah) || 0;
      if (t.kategori === "Isi Ulang Galon") galon += val;
      else if (t.kategori === "BPSPAM") bpspam += val;
      else if (t.kategori === "Air Kemasan Cup") cup += val;
      else if (t.kategori === "Wifi & Limbah") wifi += val;
      else if (t.kategori === "Beban Pelanggan BPSPAM") beban += val;
    }
    $("bhGalon").value = galon;
    $("bhBpspam").value = bpspam;
    $("bhCup").value = cup;
    $("bhWifi").value = wifi;
    $("bhBeban").value = beban;

    const yrObj = getYearObj();
    const savedCfg = (yrObj.bagiHasilConfig && yrObj.bagiHasilConfig[String(currentMonth)]) || null;
    $("bhSkema").value = savedCfg ? String(savedCfg.porsiDesaPct || 70) : "70";
    $("bhPakaiKes").checked = savedCfg ? !!savedCfg.pakaiKes : false;
    $("bhPakaiSos").checked = savedCfg ? !!savedCfg.pakaiSos : false;

    const petugasContainer = $("bhPetugasInputs");
    petugasContainer.innerHTML = state.profile.petugasLapangan.map((p) => {
      const val = savedCfg && savedCfg.gajiLapangan && savedCfg.gajiLapangan[p.id] != null
        ? savedCfg.gajiLapangan[p.id]
        : p.gajiDefault;
      return `
        <div class="field">
          <label>${esc(p.nama)} (Rp)</label>
          <input type="number" class="bh-petugas-input" data-pid="${esc(p.id)}" min="0" value="${val}">
        </div>
      `;
    }).join("");
  }

  function renderBagiHasil() {
    const galon = Number($("bhGalon").value) || 0;
    const bpspam = Number($("bhBpspam").value) || 0;
    const cup = Number($("bhCup").value) || 0;
    const wifi = Number($("bhWifi").value) || 0;
    const beban = Number($("bhBeban").value) || 0;
    const skemaDesaPct = Number($("bhSkema").value) || 70;
    const skemaGajiPct = 100 - skemaDesaPct;
    const pakaiKes = $("bhPakaiKes").checked;
    const pakaiSos = $("bhPakaiSos").checked;

    const totalBersih = galon + bpspam + cup + wifi;
    const untukDesaTotal = totalBersih * (skemaDesaPct / 100);
    const untukGajiTotal = totalBersih * (skemaGajiPct / 100);

    // Alokasi Pos Desa (persentase dari porsi Desa, persis pola template: 25%, 35%, 10%, 10%, 10%, 10%)
    const labaDesa = untukDesaTotal * 0.25;
    const cadanganUmum = untukDesaTotal * 0.35;
    const cadanganTujuan = untukDesaTotal * 0.10;
    const jasaProduksi = untukDesaTotal * 0.10;
    const danaKes = pakaiKes ? untukDesaTotal * 0.10 : 0;
    const danaSos = pakaiSos ? untukDesaTotal * 0.10 : 0;
    const sisaDesaKeHonor = (pakaiKes ? 0 : untukDesaTotal * 0.10) + (pakaiSos ? 0 : untukDesaTotal * 0.10);
    const totalDesaDialokasikan = labaDesa + cadanganUmum + cadanganTujuan + jasaProduksi + danaKes + danaSos;

    // Honor Pengurus sesuai rumus template:
    // Penasihat 10% dari porsi gaji, Pengawas 7% dari porsi gaji, Pengurus inti 83% dari porsi gaji + sisa porsi Desa yang tidak diaktifkan
    const penasihatRaw = untukGajiTotal * 0.10;
    const pengawasRaw = untukGajiTotal * 0.07;
    const sisa83 = untukGajiTotal * 0.83;
    const poolPengurusInti = sisa83 + sisaDesaKeHonor;
    const perPengurusInti = poolPengurusInti / 4;

    // Gaji Petugas Lapangan
    const petugasInputs = Array.from(document.querySelectorAll(".bh-petugas-input"));
    const petugasList = state.profile.petugasLapangan.map((p) => {
      const inp = petugasInputs.find((el) => el.dataset.pid === p.id);
      return { ...p, gaji: inp ? (Number(inp.value) || 0) : p.gajiDefault };
    });
    const totalLapangan = petugasList.reduce((acc, p) => acc + p.gaji, 0);
    const selisihBeban = beban - totalLapangan; // negatif jika beban pelanggan kurang menutup gaji lapangan

    // Jika selisihBeban < 0, potong setengah-setengah ke Penasihat & Pengawas bila cukup, atau tampilkan potongan
    let penasihatBersih = penasihatRaw;
    let pengawasBersih = pengawasRaw;
    let potCatatan = "";
    if (selisihBeban < 0) {
      const kurang = Math.abs(selisihBeban);
      const potEach = kurang / 2;
      if (penasihatRaw >= potEach && pengawasRaw >= potEach) {
        penasihatBersih -= potEach;
        pengawasBersih -= potEach;
        potCatatan = `Kekurangan uang beban (Rp ${fmtRp(kurang)}) dipotong masing-masing Rp ${fmtRp(potEach)} dari Penasihat & Pengawas.`;
      } else {
        potCatatan = `Uang beban kurang Rp ${fmtRp(kurang)} dari gaji petugas lapangan.`;
      }
    }

    const totalHonorPengurus = (perPengurusInti * 4) + penasihatBersih + pengawasBersih;
    const totalSemuaHonor = totalHonorPengurus + totalLapangan;
    const monthName = MONTHS[currentMonth - 1];
    const prof = state.profile;

    // Data Ayam Petelur dari BKU bulan ini
    const info = calcMonthSummary(currentMonth);
    let ayamMasuk = 0, ayamOps = 0, ayamDesa = 0, ayamGaji = 0, ayamPulet = 0;
    for (const t of info.txs) {
      const v = Number(t.jumlah) || 0;
      if (t.tipe === "M" && t.kategori === "Ayam Petelur") ayamMasuk += v;
      if (t.tipe === "K" && t.kategori === "Operasional Ayam Petelur") ayamOps += v;
      if (t.tipe === "K" && t.kategori === "Tabungan Cadangan Pulet") ayamPulet += v;
      if (t.tipe === "K" && t.kategori === "Bagi Hasil Desa" && t.uraian.toLowerCase().includes("telur")) ayamDesa += v;
      if (t.tipe === "K" && t.kategori === "Gaji Pengurus" && t.uraian.toLowerCase().includes("telur")) ayamGaji += v;
    }

    const round1000 = (n) => Math.round(n / 1000) * 1000;
    const pengurusRows = [
      { nama: prof.direktur, jabatan: "DIREKTUR", gaji: perPengurusInti },
      { nama: prof.sekretaris, jabatan: "SEKRETARIS", gaji: perPengurusInti },
      { nama: prof.bendahara, jabatan: "BENDAHARA", gaji: perPengurusInti },
      { nama: prof.kepalaBpspam, jabatan: "KEPALA UNIT BPSPAM", gaji: perPengurusInti },
      { nama: prof.penasihat, jabatan: "PENASIHAT", gaji: penasihatBersih },
      { nama: prof.pengawas, jabatan: "PENGAWAS", gaji: pengawasBersih }
    ];
    const totalBulatPengurus = pengurusRows.reduce((a, r) => a + round1000(r.gaji), 0);

    $("bagiHasilOutput").innerHTML = `
      <div class="card">
        <div class="doc-header">
          <img src="logo-bumdes.jpg" alt="Logo BUMDes" class="doc-logo">
          <h2>PEMBAGIAN HASIL UNIT USAHA GALON, AIR KEMASAN, WIFI &amp; BPSPAM</h2>
          <h3>${esc(prof.namaBumdes)} ${esc(prof.subNama)} — BULAN ${monthName.toUpperCase()} ${currentYear}</h3>
        </div>

        <div class="two-col">
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th colspan="2">A. Ringkasan Pendapatan &amp; Porsi</th></tr>
              </thead>
              <tbody>
                <tr><td>1. Total Bersih Unit Usaha Galon</td><td class="num">Rp ${fmtRp(galon)}</td></tr>
                <tr><td>2. Total Bersih Unit Usaha BPSPAM / Pamsimas</td><td class="num">Rp ${fmtRp(bpspam)}</td></tr>
                <tr><td>3. Total Bersih Air Kemasan Cup</td><td class="num">Rp ${fmtRp(cup)}</td></tr>
                <tr><td>4. Bagi Hasil Wifi &amp; Barang Limbah</td><td class="num">Rp ${fmtRp(wifi)}</td></tr>
                <tr class="total-row"><td>Total Bersih Keseluruhan</td><td class="num">Rp ${fmtRp(totalBersih)}</td></tr>
                <tr><td>Untuk Desa dll (${skemaDesaPct}%)</td><td class="num">Rp ${fmtRp(untukDesaTotal)}</td></tr>
                <tr><td>Untuk Gaji BUMDes (${skemaGajiPct}%)</td><td class="num">Rp ${fmtRp(untukGajiTotal)}</td></tr>
                <tr><td>Tambahan Uang Beban Pelanggan BPSPAM</td><td class="num">Rp ${fmtRp(beban)}</td></tr>
              </tbody>
            </table>
          </div>

          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>B. Alokasi Porsi Desa &amp; Cadangan</th>
                  <th class="center">Tarif</th>
                  <th class="num">Jumlah (Rp)</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>1. Laba Desa (PADes)</td><td class="center">25%</td><td class="num">${fmtRp(labaDesa)}</td></tr>
                <tr><td>2. Cadangan Umum</td><td class="center">35%</td><td class="num">${fmtRp(cadanganUmum)}</td></tr>
                <tr><td>3. Cadangan Tujuan</td><td class="center">10%</td><td class="num">${fmtRp(cadanganTujuan)}</td></tr>
                <tr><td>4. Dana Kesejahteraan</td><td class="center">${pakaiKes ? "10%" : "0%"}</td><td class="num">${fmtRp(danaKes)}</td></tr>
                <tr><td>5. Jasa Produksi</td><td class="center">10%</td><td class="num">${fmtRp(jasaProduksi)}</td></tr>
                <tr><td>6. Dana Sosial</td><td class="center">${pakaiSos ? "10%" : "0%"}</td><td class="num">${fmtRp(danaSos)}</td></tr>
                <tr class="total-row"><td colspan="2">Total Dialokasikan ke Pos Desa &amp; Cadangan</td><td class="num">Rp ${fmtRp(totalDesaDialokasikan)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="no-print" style="margin-top:12px; display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          <button type="button" class="btn btn-primary" id="btnCatatKeBku">+ Catat Gaji &amp; Laba Desa ke BKU ${monthName}</button>
          <span class="helper-text">${esc(potCatatan || "Total Gaji Pengurus + Petugas Lapangan: Rp " + fmtRp(totalSemuaHonor))}</span>
        </div>
      </div>

      <div class="card print-break">
        <div class="doc-header">
          <img src="logo-bumdes.jpg" alt="Logo BUMDes" class="doc-logo">
          <h2>TANDA PENERIMAAN HONOR DAN TUNJANGAN PENGELOLA</h2>
          <h3>${esc(prof.namaBumdes)} ${esc(prof.subNama)} — KUTAKEMBARAN</h3>
          <p>BULAN: ${monthName.toUpperCase()} ${currentYear}</p>
        </div>

        <div class="table-wrap" style="margin-bottom:16px;">
          <table>
            <thead>
              <tr>
                <th class="center" style="width:40px;">NO</th>
                <th>NAMA</th>
                <th>JABATAN</th>
                <th class="num">JUMLAH GAJI</th>
                <th class="num">PEMBULATAN</th>
                <th class="center" style="width:150px;">TANDA TANGAN</th>
              </tr>
            </thead>
            <tbody>
              ${pengurusRows.map((r, i) => `
                <tr>
                  <td class="center">${i + 1}</td>
                  <td>${esc(r.nama)}</td>
                  <td>${esc(r.jabatan)}</td>
                  <td class="num">Rp ${fmtRp(r.gaji)}</td>
                  <td class="num">Rp ${fmtRp(round1000(r.gaji))}</td>
                  <td style="height:28px;">${i + 1}…………………</td>
                </tr>
              `).join("")}
              <tr class="total-row">
                <td colspan="3" class="center">JUMLAH</td>
                <td class="num">Rp ${fmtRp(totalHonorPengurus)}</td>
                <td class="num">Rp ${fmtRp(totalBulatPengurus)}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3 style="font-size:14px; margin:14px 0 6px;">Petugas Lapangan BPSPAM</h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th class="center" style="width:40px;">NO</th>
                <th>NAMA</th>
                <th>JABATAN</th>
                <th class="num">JUMLAH GAJI</th>
                <th class="center" style="width:150px;">TANDA TANGAN</th>
              </tr>
            </thead>
            <tbody>
              ${petugasList.map((p, i) => `
                <tr>
                  <td class="center">${i + 1}</td>
                  <td>${esc(p.nama)}</td>
                  <td>${esc(p.jabatan)}</td>
                  <td class="num">Rp ${fmtRp(p.gaji)}</td>
                  <td style="height:28px;">${i + 1}…………………</td>
                </tr>
              `).join("")}
              <tr class="total-row">
                <td colspan="3" class="center">JUMLAH PETUGAS LAPANGAN</td>
                <td class="num">Rp ${fmtRp(totalLapangan)}</td>
                <td></td>
              </tr>
              <tr class="total-row">
                <td colspan="3" class="center">TOTAL HONOR PENGURUS + PETUGAS LAPANGAN</td>
                <td class="num">Rp ${fmtRp(totalSemuaHonor)}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="sign-grid">
          <div>
            <p style="margin:0;">Mengetahui,</p>
            <p style="margin:0; font-weight:600;">Direktur BUMDes</p>
            <div class="sign-space"></div>
            <p style="margin:0; font-weight:700; text-decoration:underline;">${esc(prof.direktur)}</p>
          </div>
          <div>
            <p style="margin:0;">${esc(prof.desa)}, ${monthName} ${currentYear}</p>
            <p style="margin:0; font-weight:600;">Bendahara,</p>
            <div class="sign-space"></div>
            <p style="margin:0; font-weight:700; text-decoration:underline;">${esc(prof.bendahara)}</p>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Ringkasan Unit Usaha Ayam Petelur (Dari BKU ${monthName} ${currentYear})</h3>
        </div>
        <div class="table-wrap">
          <table>
            <tr><td>Pendapatan Penjualan Telur</td><td class="num">Rp ${fmtRp(ayamMasuk)}</td></tr>
            <tr><td>Pengeluaran Operasional Harian (Pakan, Honor Kandang, dll)</td><td class="num">Rp ${fmtRp(ayamOps)}</td></tr>
            <tr><td>Setor Tabungan Cadangan Pulet</td><td class="num">Rp ${fmtRp(ayamPulet)}</td></tr>
            <tr><td>Bagi Hasil ke Desa (Unit Telur)</td><td class="num">Rp ${fmtRp(ayamDesa)}</td></tr>
            <tr><td>Gaji Pengurus (Unit Telur)</td><td class="num">Rp ${fmtRp(ayamGaji)}</td></tr>
            <tr class="total-row"><td>Surplus / Sisa Kas Unit Telur</td><td class="num">Rp ${fmtRp(ayamMasuk - ayamOps - ayamPulet - ayamDesa - ayamGaji)}</td></tr>
          </table>
        </div>
      </div>
    `;

    $("btnCatatKeBku").onclick = async () => {
      const mObj = getMonthObj(currentMonth);
      const tglAkhir = new Date(Number(currentYear), currentMonth, 0).getDate();
      mObj.transactions.push({
        id: uid("tx"),
        tanggal: tglAkhir,
        uraian: `Pengeluaran Pembayaran Gaji Pengurus Bumdes ${monthName} ${currentYear} (Unit BPSPam & Galon)`,
        noBku: suggestNoBku("K"),
        tipe: "K",
        jumlah: Math.round(totalSemuaHonor),
        kategori: "Gaji Pengurus",
        keterangan: "Otomatis dari Bagi Hasil"
      });
      mObj.transactions.push({
        id: uid("tx"),
        tanggal: tglAkhir,
        uraian: `Pengeluaran Bagi Hasil Persentase ke Desa Bulan ${monthName} ${currentYear} (Unit BPSPam & Galon)`,
        noBku: suggestNoBku("K"),
        tipe: "K",
        jumlah: Math.round(labaDesa),
        kategori: "Bagi Hasil Desa",
        keterangan: "Otomatis dari Bagi Hasil"
      });
      await saveData();
      alert(`Berhasil mencatat Gaji Pengurus (Rp ${fmtRp(Math.round(totalSemuaHonor))}) dan Laba Desa (Rp ${fmtRp(Math.round(labaDesa))}) ke BKU ${monthName}.`);
      renderBku();
    };
  }

  // ---- TAB 3: DANA CADANGAN & LABA DESA ----
  function renderCadangan() {
    const funds = state.danaCadangan;
    const keys = Object.keys(funds);
    if (!funds[currentFundKey]) currentFundKey = keys[0];

    $("cadanganSubTabs").innerHTML = keys.map((k) =>
      `<button type="button" class="sub-tab-btn ${k === currentFundKey ? "active" : ""}" data-fund="${k}">${esc(funds[k].nama)}</button>`
    ).join("") + `<button type="button" class="sub-tab-btn ${currentFundKey === "_rekap" ? "active" : ""}" data-fund="_rekap">Rekap Semua Saldo</button>`;

    if (currentFundKey === "_rekap") {
      $("formCadangan").classList.add("hidden");
      let grand = 0;
      const rows = keys.map((k, idx) => {
        const f = funds[k];
        const deb = (f.entries || []).reduce((a, e) => a + (Number(e.debet) || 0), 0);
        const kre = (f.entries || []).reduce((a, e) => a + (Number(e.kredit) || 0), 0);
        const akhir = (Number(f.saldoAwal) || 0) + deb - kre;
        grand += akhir;
        return `
          <tr>
            <td class="center">${idx + 1}</td>
            <td>${esc(f.nama)}</td>
            <td class="num">Rp ${fmtRp(f.saldoAwal)}</td>
            <td class="num">Rp ${fmtRp(deb)}</td>
            <td class="num">Rp ${fmtRp(kre)}</td>
            <td class="num"><strong>Rp ${fmtRp(akhir)}</strong></td>
          </tr>
        `;
      }).join("");

      $("cadanganContent").innerHTML = `
        <div class="doc-header">
          <img src="logo-bumdes.jpg" alt="Logo BUMDes" class="doc-logo">
          <h2>REKAP AKHIR LABA DESA &amp; DANA CADANGAN MODAL</h2>
          <h3>${esc(state.profile.namaBumdes)} ${esc(state.profile.subNama)}</h3>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th class="center">NO</th>
                <th>POS DANA</th>
                <th class="num">SALDO AWAL</th>
                <th class="num">PEMASUKAN</th>
                <th class="num">PENGELUARAN</th>
                <th class="num">SALDO AKHIR</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
              <tr class="total-row">
                <td colspan="5" class="center">TOTAL SALDO KESELURUHAN</td>
                <td class="num">Rp ${fmtRp(grand)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      `;
      return;
    }

    $("formCadangan").classList.remove("hidden");
    const fund = funds[currentFundKey];
    let totDeb = 0, totKre = 0;
    for (const e of fund.entries || []) {
      totDeb += Number(e.debet) || 0;
      totKre += Number(e.kredit) || 0;
    }
    const penerimaan = (Number(fund.saldoAwal) || 0) + totDeb;
    const saldoAkhir = penerimaan - totKre;

    $("cadanganContent").innerHTML = `
      <div class="doc-header">
          <img src="logo-bumdes.jpg" alt="Logo BUMDes" class="doc-logo">
        <h2>${esc(fund.nama.toUpperCase())}</h2>
        <h3>${esc(state.profile.namaBumdes)} ${esc(state.profile.subNama)}</h3>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="center" style="width:45px;">NO</th>
              <th style="width:110px;">BULAN</th>
              <th>URAIAN</th>
              <th class="num" style="width:140px;">DEBET (Rp)</th>
              <th class="num" style="width:140px;">KREDIT (Rp)</th>
              <th class="center action-col" style="width:80px;">AKSI</th>
            </tr>
          </thead>
          <tbody>
            <tr class="saldo-row">
              <td class="center">-</td>
              <td>-</td>
              <td>Saldo Awal</td>
              <td class="num">${fmtRp(fund.saldoAwal)}</td>
              <td class="num">-</td>
              <td class="action-col"></td>
            </tr>
            ${(fund.entries || []).map((e, i) => `
              <tr>
                <td class="center">${i + 1}</td>
                <td>${esc(e.bulan)}</td>
                <td>${esc(e.uraian)}</td>
                <td class="num">${e.debet ? fmtRp(e.debet) : ""}</td>
                <td class="num">${e.kredit ? fmtRp(e.kredit) : ""}</td>
                <td class="center action-col">
                  <button type="button" class="btn btn-sm btn-danger" data-del-fund-entry="${esc(e.id)}">Hapus</button>
                </td>
              </tr>
            `).join("")}
            <tr class="total-row">
              <td colspan="3" class="center">Jumlah Akhir (Saldo Akhir: Rp ${fmtRp(saldoAkhir)})</td>
              <td class="num">Rp ${fmtRp(penerimaan)}</td>
              <td class="num">Rp ${fmtRp(totKre)}</td>
              <td class="action-col"></td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  }

  // ---- TAB 4: ASET & PENYUSUTAN ----
  function calcAssetSummary() {
    const list = state.assets || [];
    let totalHarga = 0, totalPenyusutan = 0, totalSisa = 0;
    const byGroup = {
      "Tanah": 0,
      "Bangunan": 0,
      "Kendaraan": 0,
      "Peralatan Komputer": 0,
      "Aktiva Tetap Lainnya": 0
    };
    const rows = list.map((a) => {
      const harga = Number(a.harga) || 0;
      const tarif = Number(a.tarifPct) || 0;
      const penyusutan = harga * (tarif / 100);
      const sisa = Math.max(0, harga - penyusutan);
      totalHarga += harga;
      totalPenyusutan += penyusutan;
      totalSisa += sisa;
      if (byGroup[a.kelompok] !== undefined) byGroup[a.kelompok] += sisa;
      else byGroup["Aktiva Tetap Lainnya"] += sisa;
      return { ...a, harga, tarif, penyusutan, sisa };
    });
    return { rows, totalHarga, totalPenyusutan, totalSisa, byGroup };
  }

  function renderAssets() {
    const sum = calcAssetSummary();
    const prof = state.profile;
    $("asetContent").innerHTML = `
      <div class="card-header no-print">
        <h2 class="card-title">Daftar Aset &amp; Penyusutan Aktiva</h2>
        <button type="button" class="btn btn-primary" onclick="window.print()">Cetak Daftar Aset</button>
      </div>
      <div class="doc-header">
          <img src="logo-bumdes.jpg" alt="Logo BUMDes" class="doc-logo">
        <h2>DAFTAR ASET &amp; PENYUSUTAN AKTIVA DALAM PENGELOLAAN</h2>
        <h3>${esc(prof.namaBumdes)} ${esc(prof.subNama)} — ${esc(prof.desa.toUpperCase())}</h3>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="center" style="width:40px;">NO</th>
              <th>NAMA ASET / JENIS AKTIVA</th>
              <th class="center" style="width:70px;">TAHUN</th>
              <th>KELOMPOK</th>
              <th class="num">HARGA PEROLEHAN</th>
              <th class="center" style="width:70px;">TARIF %</th>
              <th class="num">PENYUSUTAN</th>
              <th class="num">NILAI SISA</th>
              <th>KETERANGAN</th>
              <th class="center action-col" style="width:110px;">AKSI</th>
            </tr>
          </thead>
          <tbody>
            ${sum.rows.map((a, i) => `
              <tr>
                <td class="center">${i + 1}</td>
                <td>${esc(a.nama)}</td>
                <td class="center">${esc(a.tahun)}</td>
                <td>${esc(a.kelompok)}</td>
                <td class="num">Rp ${fmtRp(a.harga)}</td>
                <td class="center">${a.tarif}%</td>
                <td class="num">Rp ${fmtRp(a.penyusutan)}</td>
                <td class="num"><strong>Rp ${fmtRp(a.sisa)}</strong></td>
                <td>${esc(a.keterangan)}</td>
                <td class="center action-col">
                  <button type="button" class="btn btn-sm" data-edit-asset="${esc(a.id)}">Edit</button>
                  <button type="button" class="btn btn-sm btn-danger" data-del-asset="${esc(a.id)}">Hapus</button>
                </td>
              </tr>
            `).join("")}
            <tr class="total-row">
              <td colspan="4" class="center">JUMLAH TOTAL</td>
              <td class="num">Rp ${fmtRp(sum.totalHarga)}</td>
              <td></td>
              <td class="num">Rp ${fmtRp(sum.totalPenyusutan)}</td>
              <td class="num">Rp ${fmtRp(sum.totalSisa)}</td>
              <td colspan="2"></td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  }

  // ---- TAB 5: LAPORAN KEUANGAN ----
  function gatherAnnualData() {
    const yrObj = getYearObj();
    const inUnits = ["BPSPAM", "Beban Pelanggan BPSPAM", "Isi Ulang Galon", "Air Kemasan Cup", "Wifi & Limbah", "Ayam Petelur", "Lainnya"];
    const outCats = ["Operasional Ayam Petelur", "Tabungan Cadangan Pulet", "Gaji Pengurus", "Bagi Hasil Desa", "Pajak PPh 0,5%", "Perbaikan & Sparepart", "Listrik", "Administrasi", "Konsumsi Rapat", "Transportasi", "Operasional Lainnya", "Lainnya"];

    const monthlyIn = {};
    const monthlyOut = {};
    inUnits.forEach((u) => { monthlyIn[u] = Array(12).fill(0); });
    outCats.forEach((c) => { monthlyOut[c] = Array(12).fill(0); });

    const sumIn = {};
    const sumOut = {};
    inUnits.forEach((u) => { sumIn[u] = 0; });
    outCats.forEach((c) => { sumOut[c] = 0; });

    for (let m = 1; m <= 12; m++) {
      const txs = getMonthObj(m).transactions || [];
      for (const t of txs) {
        const amt = Number(t.jumlah) || 0;
        if (t.tipe === "M") {
          const k = inUnits.includes(t.kategori) ? t.kategori : "Lainnya";
          monthlyIn[k][m - 1] += amt;
          sumIn[k] += amt;
        } else {
          const k = outCats.includes(t.kategori) ? t.kategori : "Lainnya";
          monthlyOut[k][m - 1] += amt;
          sumOut[k] += amt;
        }
      }
    }

    const totalInAll = Object.values(sumIn).reduce((a, b) => a + b, 0);
    const totalOutAll = Object.values(sumOut).reduce((a, b) => a + b, 0);
    const decSummary = calcMonthSummary(12);
    return { yrObj, inUnits, outCats, monthlyIn, monthlyOut, sumIn, sumOut, totalInAll, totalOutAll, saldoAwalTahun: Number(yrObj.saldoAwalTahun) || 0, saldoAkhirDes: decSummary.saldoAkhir };
  }

  function renderReport() {
    const d = gatherAnnualData();
    const prof = state.profile;
    const assets = calcAssetSummary();

    if (currentReport === "rekap") {
      const mHeaders = MONTHS.map((m) => `<th class="num">${m.slice(0, 3).toUpperCase()}</th>`).join("");
      const buildMatrix = (keys, map, totals) => keys.map((k, i) => {
        const rowTotal = totals[k];
        const cells = map[k].map((v) => `<td class="num">${v ? fmtRp(v) : "-"}</td>`).join("");
        return `<tr><td class="center">${i + 1}</td><td>${esc(k)}</td>${cells}<td class="num"><strong>${fmtRp(rowTotal)}</strong></td></tr>`;
      }).join("");

      $("laporanContent").innerHTML = `
        <div class="doc-header">
          <img src="logo-bumdes.jpg" alt="Logo BUMDes" class="doc-logo">
          <h2>REKAP PEMASUKAN DAN PENGELUARAN UNIT USAHA</h2>
          <h3>${esc(prof.namaBumdes)} ${esc(prof.subNama)} — TAHUN ${currentYear}</h3>
        </div>
        <h3 style="font-size:14px; margin:8px 0;">A. Pemasukan per Unit Usaha</h3>
        <div class="table-wrap" style="margin-bottom:18px;">
          <table>
            <thead><tr><th class="center">NO</th><th>UNIT USAHA</th>${mHeaders}<th class="num">JUMLAH</th></tr></thead>
            <tbody>
              ${buildMatrix(d.inUnits, d.monthlyIn, d.sumIn)}
              <tr class="total-row">
                <td colspan="2" class="center">TOTAL PEMASUKAN</td>
                ${MONTHS.map((_, idx) => `<td class="num">${fmtRp(d.inUnits.reduce((a, u) => a + d.monthlyIn[u][idx], 0))}</td>`).join("")}
                <td class="num">Rp ${fmtRp(d.totalInAll)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <h3 style="font-size:14px; margin:8px 0;">B. Pengeluaran per Kategori</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th class="center">NO</th><th>KATEGORI PENGELUARAN</th>${mHeaders}<th class="num">JUMLAH</th></tr></thead>
            <tbody>
              ${buildMatrix(d.outCats, d.monthlyOut, d.sumOut)}
              <tr class="total-row">
                <td colspan="2" class="center">TOTAL PENGELUARAN</td>
                ${MONTHS.map((_, idx) => `<td class="num">${fmtRp(d.outCats.reduce((a, c) => a + d.monthlyOut[c][idx], 0))}</td>`).join("")}
                <td class="num">Rp ${fmtRp(d.totalOutAll)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      `;
      return;
    }

    if (currentReport === "labarugi") {
      const pendapatan = d.sumIn["BPSPAM"] + d.sumIn["Beban Pelanggan BPSPAM"] + d.sumIn["Isi Ulang Galon"] + d.sumIn["Air Kemasan Cup"] + d.sumIn["Wifi & Limbah"] + d.sumIn["Ayam Petelur"];
      const hpp = d.sumOut["Perbaikan & Sparepart"] + d.sumOut["Operasional Ayam Petelur"];
      const labaBruto = pendapatan - hpp;
      const biayaAdm = d.sumOut["Gaji Pengurus"] + d.sumOut["Listrik"] + d.sumOut["Administrasi"] + d.sumOut["Konsumsi Rapat"] + d.sumOut["Transportasi"] + d.sumOut["Operasional Lainnya"] + d.sumOut["Lainnya"];
      const labaUsaha = labaBruto - biayaAdm;
      const pendLain = d.sumIn["Lainnya"];
      const labaSebelumPajak = labaUsaha + pendLain;
      const pajak = d.sumOut["Pajak PPh 0,5%"];
      const labaBersih = labaSebelumPajak - pajak;

      $("laporanContent").innerHTML = `
        <div class="doc-header">
          <img src="logo-bumdes.jpg" alt="Logo BUMDes" class="doc-logo">
          <h2>LAPORAN LABA RUGI</h2>
          <h3>${esc(prof.namaBumdes)} ${esc(prof.subNama)} — KUTAKEMBARAN</h3>
          <p>Untuk Periode Tahun ${currentYear}</p>
        </div>
        <div class="table-wrap" style="max-width:760px; margin:0 auto;">
          <table>
            <tr class="saldo-row"><td colspan="2"><strong>1. Pendapatan Usaha</strong></td></tr>
            <tr><td style="padding-left:24px;">Unit Usaha BPSPAM (termasuk Beban Pelanggan)</td><td class="num">Rp ${fmtRp(d.sumIn["BPSPAM"] + d.sumIn["Beban Pelanggan BPSPAM"])}</td></tr>
            <tr><td style="padding-left:24px;">Unit Usaha Air Isi Ulang Galon</td><td class="num">Rp ${fmtRp(d.sumIn["Isi Ulang Galon"])}</td></tr>
            <tr><td style="padding-left:24px;">Unit Usaha Air Cup Kemasan</td><td class="num">Rp ${fmtRp(d.sumIn["Air Kemasan Cup"])}</td></tr>
            <tr><td style="padding-left:24px;">Bagi Hasil Wifi &amp; Barang Limbah</td><td class="num">Rp ${fmtRp(d.sumIn["Wifi & Limbah"])}</td></tr>
            <tr><td style="padding-left:24px;">Unit Usaha Ayam Petelur</td><td class="num">Rp ${fmtRp(d.sumIn["Ayam Petelur"])}</td></tr>
            <tr class="total-row"><td>Jumlah Pendapatan Usaha</td><td class="num">Rp ${fmtRp(pendapatan)}</td></tr>

            <tr class="saldo-row"><td colspan="2"><strong>2. Biaya Langsung / HPP Usaha</strong></td></tr>
            <tr><td style="padding-left:24px;">Sparepart &amp; Perbaikan Unit Usaha</td><td class="num">Rp ${fmtRp(d.sumOut["Perbaikan & Sparepart"])}</td></tr>
            <tr><td style="padding-left:24px;">Operasional Harian Ayam Petelur</td><td class="num">Rp ${fmtRp(d.sumOut["Operasional Ayam Petelur"])}</td></tr>
            <tr><td><strong>Laba Bruto</strong></td><td class="num"><strong>Rp ${fmtRp(labaBruto)}</strong></td></tr>

            <tr class="saldo-row"><td colspan="2"><strong>3. Biaya Umum &amp; Administrasi</strong></td></tr>
            <tr><td style="padding-left:24px;">Gaji &amp; Tunjangan Pengurus / Petugas</td><td class="num">Rp ${fmtRp(d.sumOut["Gaji Pengurus"])}</td></tr>
            <tr><td style="padding-left:24px;">Biaya Listrik</td><td class="num">Rp ${fmtRp(d.sumOut["Listrik"])}</td></tr>
            <tr><td style="padding-left:24px;">Administrasi Perkantoran</td><td class="num">Rp ${fmtRp(d.sumOut["Administrasi"])}</td></tr>
            <tr><td style="padding-left:24px;">Biaya Konsumsi Rapat</td><td class="num">Rp ${fmtRp(d.sumOut["Konsumsi Rapat"])}</td></tr>
            <tr><td style="padding-left:24px;">Biaya Transportasi / SPPD</td><td class="num">Rp ${fmtRp(d.sumOut["Transportasi"])}</td></tr>
            <tr><td style="padding-left:24px;">Biaya Operasional Lainnya</td><td class="num">Rp ${fmtRp(d.sumOut["Operasional Lainnya"] + d.sumOut["Lainnya"])}</td></tr>
            <tr><td><strong>Jumlah Biaya Umum &amp; Administrasi</strong></td><td class="num"><strong>Rp ${fmtRp(biayaAdm)}</strong></td></tr>
            <tr><td><strong>Laba Usaha</strong></td><td class="num"><strong>Rp ${fmtRp(labaUsaha)}</strong></td></tr>
            <tr><td>Pendapatan Lain di Luar Usaha</td><td class="num">Rp ${fmtRp(pendLain)}</td></tr>
            <tr><td>Laba Netto Sebelum Pajak</td><td class="num">Rp ${fmtRp(labaSebelumPajak)}</td></tr>
            <tr><td>Pajak Penghasilan (PPh 0,5%)</td><td class="num">Rp ${fmtRp(pajak)}</td></tr>
            <tr class="total-row"><td>LABA NETTO SETELAH PAJAK</td><td class="num">Rp ${fmtRp(labaBersih)}</td></tr>
          </table>
        </div>
        <div class="sign-grid" style="max-width:760px; margin:24px auto 0;">
          <div>
            <p style="margin:0;">Mengetahui,</p><p style="margin:0; font-weight:600;">Direktur BUMDes</p>
            <div class="sign-space"></div>
            <p style="margin:0; font-weight:700; text-decoration:underline;">${esc(prof.direktur)}</p>
          </div>
          <div>
            <p style="margin:0;">${esc(prof.desa)}, 31 Desember ${currentYear}</p><p style="margin:0; font-weight:600;">Bendahara,</p>
            <div class="sign-space"></div>
            <p style="margin:0; font-weight:700; text-decoration:underline;">${esc(prof.bendahara)}</p>
          </div>
        </div>
      `;
      return;
    }

    if (currentReport === "neraca") {
      const kasBank = d.saldoAkhirDes;
      const piutang = Number(d.yrObj.piutang) || 0;
      const aktivaLancar = kasBank + piutang;
      const aktivaTetap = assets.totalSisa;
      const totalAktiva = aktivaLancar + aktivaTetap;

      const utang = Number(d.yrObj.utang) || 0;
      const modalAwal = Number(d.yrObj.modalUsahaAwal) || 0;
      const selisihModal = totalAktiva - utang - modalAwal;

      $("laporanContent").innerHTML = `
        <div class="doc-header">
          <img src="logo-bumdes.jpg" alt="Logo BUMDes" class="doc-logo">
          <h2>NERACA</h2>
          <h3>${esc(prof.namaBumdes)} ${esc(prof.subNama)} — ${esc(prof.desa.toUpperCase())}</h3>
          <p>Per 31 Desember ${currentYear}</p>
        </div>
        <div class="two-col">
          <div class="table-wrap">
            <table>
              <thead><tr><th colspan="2">AKTIVA</th></tr></thead>
              <tbody>
                <tr class="saldo-row"><td colspan="2"><strong>1. Aktiva Lancar</strong></td></tr>
                <tr><td style="padding-left:24px;">Kas dan Bank (Saldo Akhir BKU)</td><td class="num">Rp ${fmtRp(kasBank)}</td></tr>
                <tr><td style="padding-left:24px;">Piutang</td><td class="num">Rp ${fmtRp(piutang)}</td></tr>
                <tr><td><strong>Jumlah Aktiva Lancar</strong></td><td class="num"><strong>Rp ${fmtRp(aktivaLancar)}</strong></td></tr>

                <tr class="saldo-row"><td colspan="2"><strong>2. Aktiva Tetap (Nilai Buku Setelah Penyusutan)</strong></td></tr>
                <tr><td style="padding-left:24px;">Tanah</td><td class="num">Rp ${fmtRp(assets.byGroup["Tanah"])}</td></tr>
                <tr><td style="padding-left:24px;">Bangunan</td><td class="num">Rp ${fmtRp(assets.byGroup["Bangunan"])}</td></tr>
                <tr><td style="padding-left:24px;">Kendaraan</td><td class="num">Rp ${fmtRp(assets.byGroup["Kendaraan"])}</td></tr>
                <tr><td style="padding-left:24px;">Peralatan Komputer</td><td class="num">Rp ${fmtRp(assets.byGroup["Peralatan Komputer"])}</td></tr>
                <tr><td style="padding-left:24px;">Aktiva Tetap Lainnya</td><td class="num">Rp ${fmtRp(assets.byGroup["Aktiva Tetap Lainnya"])}</td></tr>
                <tr><td><strong>Jumlah Aktiva Tetap</strong></td><td class="num"><strong>Rp ${fmtRp(aktivaTetap)}</strong></td></tr>

                <tr class="total-row"><td>TOTAL AKTIVA</td><td class="num">Rp ${fmtRp(totalAktiva)}</td></tr>
              </tbody>
            </table>
          </div>

          <div class="table-wrap">
            <table>
              <thead><tr><th colspan="2">PASIVA</th></tr></thead>
              <tbody>
                <tr class="saldo-row"><td colspan="2"><strong>1. Utang</strong></td></tr>
                <tr><td style="padding-left:24px;">Utang Usaha / Pajak / Lainnya</td><td class="num">Rp ${fmtRp(utang)}</td></tr>
                <tr><td><strong>Jumlah Utang</strong></td><td class="num"><strong>Rp ${fmtRp(utang)}</strong></td></tr>

                <tr class="saldo-row"><td colspan="2"><strong>2. Modal</strong></td></tr>
                <tr><td style="padding-left:24px;">Modal Usaha Awal</td><td class="num">Rp ${fmtRp(modalAwal)}</td></tr>
                <tr><td style="padding-left:24px;">Perubahan Modal / Cadangan Tahun ${currentYear}</td><td class="num">Rp ${fmtRp(selisihModal)}</td></tr>
                <tr><td><strong>Jumlah Modal</strong></td><td class="num"><strong>Rp ${fmtRp(totalAktiva - utang)}</strong></td></tr>

                <tr class="total-row"><td>TOTAL PASIVA</td><td class="num">Rp ${fmtRp(totalAktiva)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      `;
      return;
    }

    // Arus Kas
    const kasOperasional = d.totalInAll - (d.totalOutAll - d.sumOut["Bagi Hasil Desa"] - d.sumOut["Tabungan Cadangan Pulet"]);
    const kasInvestasi = 0;
    const kasPendanaan = -(d.sumOut["Bagi Hasil Desa"] + d.sumOut["Tabungan Cadangan Pulet"]);
    const totalArusKas = kasOperasional + kasInvestasi + kasPendanaan;
    const saldoAkhirKas = d.saldoAwalTahun + totalArusKas;

    $("laporanContent").innerHTML = `
      <div class="doc-header">
          <img src="logo-bumdes.jpg" alt="Logo BUMDes" class="doc-logo">
        <h2>LAPORAN ARUS KAS</h2>
        <h3>${esc(prof.namaBumdes)} ${esc(prof.subNama)} — ${esc(prof.desa.toUpperCase())}</h3>
        <p>Untuk Periode Tahun ${currentYear}</p>
      </div>
      <div class="table-wrap" style="max-width:720px; margin:0 auto;">
        <table>
          <tr class="saldo-row"><td><strong>SALDO AWAL KAS 1 JANUARI ${currentYear}</strong></td><td class="num"><strong>Rp ${fmtRp(d.saldoAwalTahun)}</strong></td></tr>
          <tr><td colspan="2"><strong>1. Arus Kas dari Aktivitas Operasional</strong></td></tr>
          <tr><td style="padding-left:24px;">Total Penerimaan Kas Usaha</td><td class="num">Rp ${fmtRp(d.totalInAll)}</td></tr>
          <tr><td style="padding-left:24px;">Total Pengeluaran Operasional, Gaji &amp; Pajak</td><td class="num">- Rp ${fmtRp(d.totalOutAll - d.sumOut["Bagi Hasil Desa"] - d.sumOut["Tabungan Cadangan Pulet"])}</td></tr>
          <tr><td><strong>Arus Kas Bersih Operasional</strong></td><td class="num"><strong>Rp ${fmtRp(kasOperasional)}</strong></td></tr>
          <tr><td colspan="2"><strong>2. Arus Kas dari Aktivitas Investasi</strong></td></tr>
          <tr><td style="padding-left:24px;">Pembelian / Penambahan Aset Tetap</td><td class="num">Rp ${fmtRp(kasInvestasi)}</td></tr>
          <tr><td colspan="2"><strong>3. Arus Kas dari Aktivitas Pendanaan &amp; Cadangan</strong></td></tr>
          <tr><td style="padding-left:24px;">Bagi Hasil Persentase ke Desa (PADes)</td><td class="num">- Rp ${fmtRp(d.sumOut["Bagi Hasil Desa"])}</td></tr>
          <tr><td style="padding-left:24px;">Setoran Tabungan Cadangan Pulet (Bank)</td><td class="num">- Rp ${fmtRp(d.sumOut["Tabungan Cadangan Pulet"])}</td></tr>
          <tr><td><strong>Arus Kas Bersih Pendanaan</strong></td><td class="num"><strong>Rp ${fmtRp(kasPendanaan)}</strong></td></tr>
          <tr><td><strong>TOTAL KENAIKAN / PENURUNAN KAS (1+2+3)</strong></td><td class="num"><strong>Rp ${fmtRp(totalArusKas)}</strong></td></tr>
          <tr class="total-row"><td>SALDO AKHIR KAS 31 DESEMBER ${currentYear}</td><td class="num">Rp ${fmtRp(saldoAkhirKas)}</td></tr>
        </table>
      </div>
    `;
  }

  // ---- TAB 6: PENGATURAN ----
  function renderSettings() {
    const p = state.profile;
    $("setNamaBumdes").value = p.namaBumdes || "";
    $("setSubNama").value = p.subNama || "";
    $("setDesa").value = p.desa || "";
    $("setDirektur").value = p.direktur || "";
    $("setSekretaris").value = p.sekretaris || "";
    $("setBendahara").value = p.bendahara || "";
    $("setKepalaBpspam").value = p.kepalaBpspam || "";
    $("setPenasihat").value = p.penasihat || "";
    $("setPengawas").value = p.pengawas || "";

    const yrObj = getYearObj();
    $("setSaldoAwalTahun").value = yrObj.saldoAwalTahun || 0;
    $("setModalAwal").value = yrObj.modalUsahaAwal || 0;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function exportBkuCsv() {
    const info = calcMonthSummary(currentMonth);
    const monthName = MONTHS[currentMonth - 1];
    const lines = [
      ["BUKU KAS UMUM (BKU)", "", "", "", "", "", ""],
      [state.profile.namaBumdes + " " + state.profile.subNama, "", "", "", "", "", ""],
      ["TAHUN " + currentYear + " BULAN " + monthName.toUpperCase(), "", "", "", "", "", ""],
      ["NO", "TANGGAL", "URAIAN", "NO.BKU", "DEBET", "KREDIT", "KETERANGAN"],
      ["", "", "Saldo Kas Bulan Lalu", "", info.saldoAwal, "", "Saldo Awal"]
    ];
    info.txs.forEach((t, i) => {
      lines.push([
        i + 1,
        t.tanggal,
        t.uraian,
        t.noBku,
        t.tipe === "M" ? t.jumlah : "",
        t.tipe === "K" ? t.jumlah : "",
        t.kategori + (t.keterangan ? " - " + t.keterangan : "")
      ]);
    });
    lines.push(["", "", "Jumlah Akhir Bulan", "", info.jumlahPenerimaan, info.totalKredit, ""]);
    lines.push(["", "", "Saldo Akhir", "", info.saldoAkhir, "", ""]);
    const csv = "\uFEFF" + lines.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    downloadFile(`BKU_${state.profile.subNama}_${monthName}_${currentYear}.csv`, csv, "text/csv;charset=utf-8");
  }

  function exportReportCsv() {
    const d = gatherAnnualData();
    const lines = [
      [`REKAP UNIT USAHA ${state.profile.subNama} TAHUN ${currentYear}`],
      ["NO", "NAMA UNIT / KATEGORI", ...MONTHS, "JUMLAH"],
      ["", "PEMASUKAN", ...MONTHS.map(() => ""), ""]
    ];
    d.inUnits.forEach((u, i) => {
      lines.push([i + 1, u, ...d.monthlyIn[u], d.sumIn[u]]);
    });
    lines.push(["", "PENGELUARAN", ...MONTHS.map(() => ""), ""]);
    d.outCats.forEach((c, i) => {
      lines.push([i + 1, c, ...d.monthlyOut[c], d.sumOut[c]]);
    });
    const csv = "\uFEFF" + lines.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    downloadFile(`Rekap_Keuangan_${state.profile.subNama}_${currentYear}.csv`, csv, "text/csv;charset=utf-8");
  }

  function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".tab-pane").forEach((p) => p.classList.toggle("hidden", p.id !== "tab-" + tab));

    if (tab === "bku") renderBku();
    else if (tab === "bagihasil") { pullBagiHasilFromBku(); renderBagiHasil(); }
    else if (tab === "cadangan") renderCadangan();
    else if (tab === "aset") renderAssets();
    else if (tab === "laporan") renderReport();
    else if (tab === "pengaturan") renderSettings();
  }

  function bindEvents() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    $("selYear").addEventListener("change", (e) => {
      currentYear = e.target.value;
      switchTab(currentTab);
    });

    $("selMonth").addEventListener("change", (e) => {
      currentMonth = Number(e.target.value);
      switchTab(currentTab);
    });

    $("txTipe").addEventListener("change", () => {
      if (!$("txEditId").value) $("txNoBku").value = suggestNoBku($("txTipe").value);
    });

    $("formTx").addEventListener("submit", async (e) => {
      e.preventDefault();
      const mObj = getMonthObj(currentMonth);
      const editId = $("txEditId").value;
      const item = {
        id: editId || uid("tx"),
        tanggal: Number($("txTanggal").value) || 1,
        tipe: $("txTipe").value,
        noBku: $("txNoBku").value.trim(),
        kategori: $("txKategori").value,
        uraian: $("txUraian").value.trim(),
        jumlah: Number($("txJumlah").value) || 0,
        keterangan: $("txKet").value.trim()
      };
      if (editId) {
        const idx = mObj.transactions.findIndex((t) => t.id === editId);
        if (idx >= 0) mObj.transactions[idx] = item;
      } else {
        mObj.transactions.push(item);
      }
      resetTxForm();
      renderBku();
      await saveData();
    });

    $("btnCancelEditTx").addEventListener("click", resetTxForm);

    $("bkuTableBody").addEventListener("click", async (e) => {
      const editBtn = e.target.closest("[data-edit-tx]");
      const delBtn = e.target.closest("[data-del-tx]");
      const mObj = getMonthObj(currentMonth);

      if (editBtn) {
        const tx = mObj.transactions.find((t) => t.id === editBtn.dataset.editTx);
        if (!tx) return;
        $("txEditId").value = tx.id;
        $("txTanggal").value = tx.tanggal;
        $("txTipe").value = tx.tipe;
        $("txNoBku").value = tx.noBku;
        $("txKategori").value = tx.kategori;
        $("txUraian").value = tx.uraian;
        $("txJumlah").value = tx.jumlah;
        $("txKet").value = tx.keterangan || "";
        $("bkuFormTitle").textContent = "Edit Transaksi BKU";
        $("btnSaveTx").textContent = "Update Transaksi";
        $("btnCancelEditTx").classList.remove("hidden");
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else if (delBtn) {
        if (!confirm("Hapus transaksi ini dari BKU?")) return;
        mObj.transactions = mObj.transactions.filter((t) => t.id !== delBtn.dataset.delTx);
        renderBku();
        await saveData();
      }
    });

    $("btnExportBkuCsv").addEventListener("click", exportBkuCsv);
    $("btnExportReportCsv").addEventListener("click", exportReportCsv);

    // Bagi Hasil live recalculate
    ["bhGalon", "bhBpspam", "bhCup", "bhWifi", "bhBeban", "bhSkema", "bhPakaiKes", "bhPakaiSos"].forEach((id) => {
      $(id).addEventListener("input", renderBagiHasil);
      $(id).addEventListener("change", renderBagiHasil);
    });
    $("bhPetugasInputs").addEventListener("input", renderBagiHasil);
    $("btnPullBkuBagiHasil").addEventListener("click", () => {
      pullBagiHasilFromBku();
      renderBagiHasil();
    });

    // Cadangan
    $("cadanganSubTabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-fund]");
      if (!btn) return;
      currentFundKey = btn.dataset.fund;
      renderCadangan();
    });

    $("formCadangan").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fund = state.danaCadangan[currentFundKey];
      if (!fund) return;
      const amt = Number($("cadJumlah").value) || 0;
      const tipe = $("cadTipe").value;
      fund.entries.push({
        id: uid("cad"),
        bulan: $("cadBulan").value.trim(),
        uraian: $("cadUraian").value.trim(),
        debet: tipe === "D" ? amt : 0,
        kredit: tipe === "K" ? amt : 0
      });
      $("cadUraian").value = "";
      $("cadJumlah").value = "";
      renderCadangan();
      await saveData();
    });

    $("cadanganContent").addEventListener("click", async (e) => {
      const del = e.target.closest("[data-del-fund-entry]");
      if (!del) return;
      if (!confirm("Hapus mutasi dana ini?")) return;
      const fund = state.danaCadangan[currentFundKey];
      fund.entries = fund.entries.filter((x) => x.id !== del.dataset.delFundEntry);
      renderCadangan();
      await saveData();
    });

    // Aset
    $("formAsset").addEventListener("submit", async (e) => {
      e.preventDefault();
      const editId = $("asEditId").value;
      const item = {
        id: editId || uid("as"),
        nama: $("asNama").value.trim(),
        tahun: Number($("asTahun").value) || 2026,
        harga: Number($("asHarga").value) || 0,
        tarifPct: Number($("asTarif").value) || 0,
        kelompok: $("asKelompok").value,
        keterangan: $("asKet").value.trim()
      };
      if (editId) {
        const idx = state.assets.findIndex((a) => a.id === editId);
        if (idx >= 0) state.assets[idx] = item;
      } else {
        state.assets.push(item);
      }
      $("asEditId").value = "";
      $("asetFormTitle").textContent = "Tambah Aset dalam Pengelolaan";
      $("btnSaveAsset").textContent = "Simpan Aset";
      $("btnCancelEditAsset").classList.add("hidden");
      $("formAsset").reset();
      $("asTahun").value = currentYear;
      $("asTarif").value = 10;
      renderAssets();
      await saveData();
    });

    $("btnCancelEditAsset").addEventListener("click", () => {
      $("asEditId").value = "";
      $("asetFormTitle").textContent = "Tambah Aset dalam Pengelolaan";
      $("btnSaveAsset").textContent = "Simpan Aset";
      $("btnCancelEditAsset").classList.add("hidden");
      $("formAsset").reset();
    });

    $("asetContent").addEventListener("click", async (e) => {
      const editBtn = e.target.closest("[data-edit-asset]");
      const delBtn = e.target.closest("[data-del-asset]");
      if (editBtn) {
        const a = state.assets.find((x) => x.id === editBtn.dataset.editAsset);
        if (!a) return;
        $("asEditId").value = a.id;
        $("asNama").value = a.nama;
        $("asTahun").value = a.tahun;
        $("asHarga").value = a.harga;
        $("asTarif").value = a.tarifPct;
        $("asKelompok").value = a.kelompok;
        $("asKet").value = a.keterangan || "";
        $("asetFormTitle").textContent = "Edit Data Aset";
        $("btnSaveAsset").textContent = "Update Aset";
        $("btnCancelEditAsset").classList.remove("hidden");
      } else if (delBtn) {
        if (!confirm("Hapus aset ini?")) return;
        state.assets = state.assets.filter((x) => x.id !== delBtn.dataset.delAsset);
        renderAssets();
        await saveData();
      }
    });

    // Laporan
    $("laporanSubTabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-report]");
      if (!btn) return;
      currentReport = btn.dataset.report;
      document.querySelectorAll("#laporanSubTabs .sub-tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.report === currentReport));
      renderReport();
    });

    // Pengaturan
    $("formProfile").addEventListener("submit", async (e) => {
      e.preventDefault();
      state.profile.namaBumdes = $("setNamaBumdes").value.trim();
      state.profile.subNama = $("setSubNama").value.trim();
      state.profile.desa = $("setDesa").value.trim();
      state.profile.direktur = $("setDirektur").value.trim();
      state.profile.sekretaris = $("setSekretaris").value.trim();
      state.profile.bendahara = $("setBendahara").value.trim();
      state.profile.kepalaBpspam = $("setKepalaBpspam").value.trim();
      state.profile.penasihat = $("setPenasihat").value.trim();
      state.profile.pengawas = $("setPengawas").value.trim();
      populatePeriodSelectors();
      await saveData();
      alert("Profil pengurus berhasil disimpan.");
    });

    $("formYearSetting").addEventListener("submit", async (e) => {
      e.preventDefault();
      const yrObj = getYearObj();
      yrObj.saldoAwalTahun = Number($("setSaldoAwalTahun").value) || 0;
      yrObj.modalUsahaAwal = Number($("setModalAwal").value) || 0;
      await saveData();
      alert("Saldo awal tahun berhasil diperbarui.");
    });

    $("btnAddYear").addEventListener("click", async () => {
      const y = String($("newYearInput").value || "").trim();
      if (!/^\d{4}$/.test(y)) {
        alert("Masukkan tahun 4 digit yang valid.");
        return;
      }
      if (state.years[y]) {
        alert("Tahun buku " + y + " sudah ada.");
        return;
      }
      const prevYear = String(Number(y) - 1);
      const prevSaldo = state.years[prevYear] ? calcMonthSummary(12, prevYear).saldoAkhir : 0;
      state.years[y] = {
        saldoAwalTahun: prevSaldo,
        modalUsahaAwal: state.years[currentYear].modalUsahaAwal || 0,
        piutang: 0,
        utang: 0,
        months: {}
      };
      currentYear = y;
      currentMonth = 1;
      populatePeriodSelectors();
      renderSettings();
      await saveData();
      alert(`Tahun buku ${y} berhasil dibuat dengan Saldo Awal Rp ${fmtRp(prevSaldo)}.`);
    });

    $("btnBackupJson").addEventListener("click", () => {
      downloadFile(`Backup_BUMDES_${state.profile.subNama}_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state, null, 2), "application/json");
    });

    $("fileRestoreJson").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || !parsed.years || !parsed.profile) {
          alert("File backup tidak sesuai format aplikasi ini.");
          return;
        }
        state = parsed;
        currentYear = Object.keys(state.years).sort().pop();
        populatePeriodSelectors();
        switchTab(currentTab);
        await saveData();
        alert("Data berhasil dipulihkan dari backup.");
      } catch (err) {
        alert("Gagal membaca file backup: " + err.message);
      }
      e.target.value = "";
    });

    $("btnResetSeed").addEventListener("click", async () => {
      if (!confirm("Reset seluruh data ke contoh template awal 2026? Perubahan yang belum di-backup akan hilang.")) return;
      state = clone(window.BUMDES_SEED);
      currentYear = "2026";
      currentMonth = 1;
      populatePeriodSelectors();
      switchTab(currentTab);
      await saveData();
    });
  }

  async function init() {
    await loadData();
    populatePeriodSelectors();
    bindEvents();
    switchTab("bku");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
