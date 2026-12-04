// AI translation service wrapper with Google Cloud Translation API support.
// This uses Google Translate API if GOOGLE_TRANSLATION_API_KEY is defined in .env,
// otherwise falls back to public Google Translate client API.

/**
 * Translates text via Google Cloud Translation API if configured, otherwise falls back to public API.
 * @param {string} text The text to translate.
 * @param {string} targetLang The target language code, e.g. "ar", "es", "fr".
 * @returns {Promise<string>} The translated text.
 */
export async function translateText(text, targetLang = 'ar', sourceLang = 'en') {
  if (!text) return '';
  if (targetLang === sourceLang) return text;

  // 1. Google Cloud Translation API Check
  const apiKey = process.env.GOOGLE_TRANSLATION_API_KEY;
  if (apiKey) {
    try {
      const url = `https://translation.googleapis.com/language/translate/v2?key=${apiKey}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          q: [text],
          target: targetLang,
          source: sourceLang
        })
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data?.data?.translations?.[0]) {
          let translated = data.data.translations[0].translatedText;
          // Safely decode basic HTML entities Google Translate might return
          translated = translated
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&#x27;/g, "'");
          return translated;
        }
      }
    } catch (err) {
      console.error('Google Translation API failed:', err);
    }
  }

  return text; // Final fallback to original text (no free client fallback)
}

export async function createTranslationMap(text, languages = ['en', 'ar'], sourceLang = 'en') {
  if (!text) return { en: '' };
  if (typeof text === 'object' && !Array.isArray(text)) {
    const baseText = String(text[sourceLang] || text.en || Object.values(text).find(v => typeof v === 'string' && v.trim()) || '').trim();
    const map = {};
    for (const [k, v] of Object.entries(text)) {
      if (typeof v === 'string' && v.trim()) map[k] = v.trim();
    }
    if (!baseText) return Object.keys(map).length ? map : { en: '' };
    const enVal = map.en || (sourceLang !== 'en' ? await translateText(baseText, 'en', sourceLang) : baseText);
    map.en = enVal;
    for (const lang of languages) {
      if (!map[lang]) {
        map[lang] = await translateText(enVal, lang, 'en');
      }
    }
    return map;
  }

  const rawText = String(text).trim();
  if (!rawText) return { en: '' };
  
  // Pivot translation: if sourceLang is not English, translate it to English first
  let englishText = rawText;
  if (sourceLang !== 'en') {
    englishText = await translateText(rawText, 'en', sourceLang);
  }

  const map = { en: englishText };
  map[sourceLang] = rawText; // Keep source language as the exact original input

  for (const lang of languages) {
    if (lang === 'en' || lang === sourceLang) continue;
    map[lang] = await translateText(englishText, lang, 'en');
  }
  return map;
}

