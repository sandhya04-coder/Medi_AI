// ------------------------------
// Normal ranges
// ------------------------------
const normalRanges = {
  "hemoglobin": { min: 13, max: 16.5 },
  "rbc": { min: 4.5, max: 5.5 },
  "wbc": { min: 4000, max: 10000 },
  "platelet": { min: 150000, max: 410000 },
  "esr": { min: 0, max: 14 },
  "mcv": { min: 83, max: 101 },
  "mch": { min: 27.1, max: 32.5 },
  "mchc": { min: 32.5, max: 36.7 },
  "neutrophils": { min: 40, max: 80 },
  "lymphocytes": { min: 20, max: 40 },
  "eosinophils": { min: 1, max: 6 },
  "monocytes": { min: 2, max: 10 },
  "basophils": { min: 0, max: 2 }
};

// ------------------------------
// Utilities
// ------------------------------
const statusBox = document.getElementById('status');
const reportBox = document.getElementById('report-text');
const explainBox = document.getElementById('ai-explanation');
const fileInput = document.getElementById('file-input');
const analyzeBtn = document.getElementById('analyze-btn');

function setStatus(msg, loading=false){
  statusBox.textContent = msg;
  statusBox.classList.toggle('loading', loading);
}

function isPDF(file){
  return file && file.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '');
}

function isImage(file){
  return file && /^image\//.test(file.type);
}

// Clean OCR-extracted text and format test results
function cleanOCRText(text) {
  return text
    .replace(/\s{2,}/g, ' ')
    .replace(/([a-zA-Z])\s+([a-zA-Z])/g, '$1$2')
    .replace(/(\d)\s+(\d)/g, '$1$2')
    .replace(/\s+([:/\-])/g, '$1')
    .replace(/([:/\-])\s+/g, '$1')
    .replace(/([a-zA-Z]{2,})\s+(\d+(\.\d+)?)/g, '$1: $2')
    .replace(/([A-Z][a-z]+[^:\n])(\d+)/g, '$1: $2')
    .replace(/([a-zA-Z0-9]+):/g, '\n$1:')
    .trim();
}

// Highlight values green/red based on ranges
function highlightValues(text) {
  let highlighted = text;
  for (const [key, range] of Object.entries(normalRanges)) {
    const regex = new RegExp(`${key}\\s*:?\\s*(\\d+(\\.\\d+)?)`, 'gi');
    highlighted = highlighted.replace(regex, (match, val) => {
      const num = parseFloat(val);
      const ok = (num >= range.min && num <= range.max);
      return `<span class="${ok ? 'highlight-ok' : 'highlight-bad'}">${match}</span>`;
    });
  }
  return highlighted;
}

// ------------------------------
// PDF extraction (client-side)
// ------------------------------
async function extractTextFromPDF(file){
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

  let fullText = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items.map(item => item.str).join(' ');
    fullText += `Page ${i}:\n${pageText}\n\n`;
  }
  return fullText.trim();
}

// OCR an image file with Tesseract (browser)
async function ocrImageFile(file){
  const imgURL = URL.createObjectURL(file);
  const result = await Tesseract.recognize(imgURL, 'eng', {
    logger: m => console.log(m)
  });
  URL.revokeObjectURL(imgURL);
  return result.data.text?.trim() || '';
}

// Fallback OCR for PDF page 1 (if extractable text is too short)
async function ocrFirstPdfPage(file){
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2.0 });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: ctx, viewport }).promise;

  const dataURL = canvas.toDataURL('image/png');
  const result = await Tesseract.recognize(dataURL, 'eng', {
    logger: m => console.log(m)
  });
  return result.data.text?.trim() || '';
}

// ------------------------------
// AI call (backend) — hides API key
// ------------------------------
async function getAIExplanation(reportText) {
  try {
    setStatus('🤖 Asking AI…', true);
    const res = await fetch('/api/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reportText })
    });
    const data = await res.json();
    explainBox.textContent = data.explanation || '🤖 No explanation.';
    setStatus('✅ Done!', false);
  } catch (err) {
    explainBox.textContent = '❌ Error: ' + err.message;
    setStatus('❌ Failed to get AI explanation', false);
  }
}

// ------------------------------
// Main flow
// ------------------------------
analyzeBtn.addEventListener('click', async () => {
  const file = fileInput.files?.[0];
  if (!file) {
    alert('Please upload a PDF or image.');
    return;
  }

  explainBox.textContent = '';
  reportBox.textContent = '';
  setStatus('📤 Reading file…', true);

  try {
    let rawText = '';

    if (isPDF(file)) {
      setStatus('📑 Extracting PDF text…', true);
      const pdfText = await extractTextFromPDF(file);
      if (pdfText.length > 20) {
        rawText = pdfText;
      } else {
        setStatus('🖼️ PDF looks scanned — running OCR…', true);
        rawText = await ocrFirstPdfPage(file);
      }
    } else if (isImage(file)) {
      setStatus('🔎 Running OCR on image…', true);
      rawText = await ocrImageFile(file);
    } else {
      setStatus('❌ Unsupported file type', false);
      return;
    }

    // Clean + structure for display
    const cleaned = cleanOCRText(rawText);
    const lines = cleaned.split('\n');
    const testLines = lines.filter(line => line.includes(':') && /\d/.test(line));

    const cleanOutput = testLines.join('\n') || cleaned || '[No readable text found]';
    reportBox.innerHTML = highlightValues(cleanOutput);

    // Build concise bullet list for AI
    const bulletFormatted = (testLines.length ? testLines : lines).map(line => `• ${line}`).join('\n');
    const finalPrompt = bulletFormatted.length > 3900 ? bulletFormatted.slice(0, 3900) : bulletFormatted;

    // Call backend AI
    await getAIExplanation(finalPrompt || '[No medical content detected]');
  } catch (err) {
    console.error(err);
    setStatus('❌ Error while processing file', false);
    explainBox.textContent = '❌ Error: ' + err.message;
  }
});




//const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=AIzaSyCHMoHN9Hp_RjJgqm0iU_qJeivIn2dcp5Q`;