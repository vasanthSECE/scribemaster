/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import { GoogleGenAI } from "@google/genai";
import { 
  Upload, 
  FileText, 
  Download, 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle,
  Image as ImageIcon,
  Type,
  File as FileIcon,
  Globe
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Initialize Gemini API
const genAI = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

interface ProcessingResult {
  rawText: string;
  cleanNotes: string;
}

interface HistoryItem extends ProcessingResult {
  id: string;
  fileName: string;
  language: string;
  timestamp: number;
  fileData: string;
  fileType: string;
}

const SUPPORTED_LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'zh', name: 'Chinese' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'hi', name: 'Hindi' },
  { code: 'ar', name: 'Arabic' },
  { code: 'ru', name: 'Russian' },
];

export default function App() {
  const [fileData, setFileData] = useState<string | null>(null);
  const [fileType, setFileType] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState('en');
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    const saved = localStorage.getItem('scribemaster_history');
    return saved ? JSON.parse(saved) : [];
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Save history to localStorage whenever it changes
  React.useEffect(() => {
    localStorage.setItem('scribemaster_history', JSON.stringify(history));
  }, [history]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setFileData(reader.result as string);
        setFileType(file.type);
        setFileName(file.name);
        setResult(null);
        setError(null);
      };
      reader.readAsDataURL(file);
    }
  };

  const convertToDigital = async () => {
    if (!fileData || !fileType) return;

    setIsProcessing(true);
    setError(null);

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "") {
      setError("API key is missing. If you're running locally, please set GEMINI_API_KEY in your .env file. (Get one at ai.google.dev)");
      setIsProcessing(false);
      return;
    }

    const languageName = SUPPORTED_LANGUAGES.find(l => l.code === selectedLanguage)?.name || 'English';

    try {
      const model = "gemini-3.1-flash-lite-preview";
      const base64Data = fileData.split(',')[1];

      const prompt = `
        You are an expert handwriting recognition, document digitization, and advanced mathematical assistant specializing in ${languageName}.
        1. Perform OCR on the provided ${fileType.includes('pdf') ? 'PDF document' : 'image'} of handwritten notes or mathematical problems written in ${languageName}. Extract the text exactly as written, including errors (this is the "Raw OCR").
        2. Then, transform that raw text into "Clean Digital Notes" in ${languageName}. 
           - Fix spelling and grammar specific to ${languageName}.
           - Reconstruct sentences from noisy OCR output.
           - If mathematical equations or problems are detected (including advanced calculus, linear algebra, differential equations, or complex algebra):
             - Format them with extreme precision using LaTeX notation ($...$ for inline and $$...$$ for blocks).
             - Provide comprehensive, rigorous step-by-step solutions for every mathematical problem found.
             - For advanced topics like calculus (derivatives, integrals, limits) or algebra (matrices, vectors, complex numbers), ensure each logical transition is clearly explained.
             - Include intermediate steps, formulas used, and the final simplified result.
           - Maintain the original structure (headings, bullet points, paragraphs).
           - Remove any garbage or non-text artifacts.
           - Ensure the output is professional, highly readable, and mathematically rigorous.
        
        Return the result in a JSON format:
        {
          "rawText": "...",
          "cleanNotes": "..."
        }
      `;

      const response = await genAI.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { data: base64Data, mimeType: fileType } }
            ]
          }
        ],
        config: {
          responseMimeType: "application/json"
        }
      });

      const textOutput = response.text;
      if (!textOutput) {
        throw new Error("The AI model returned an empty response.");
      }

      try {
        // Robust JSON parsing: handle potential markdown wrapping or extra text
        let cleanJson = textOutput.trim();
        if (cleanJson.startsWith("```json")) {
          cleanJson = cleanJson.replace(/^```json\n?/, "").replace(/\n?```$/, "");
        } else if (cleanJson.startsWith("```")) {
          cleanJson = cleanJson.replace(/^```\n?/, "").replace(/\n?```$/, "");
        }
        
        // Find the first '{' and last '}' to extract just the JSON object if there's surrounding text
        const startIdx = cleanJson.indexOf('{');
        const endIdx = cleanJson.lastIndexOf('}');
        if (startIdx !== -1 && endIdx !== -1) {
          cleanJson = cleanJson.substring(startIdx, endIdx + 1);
        }

        const parsed = JSON.parse(cleanJson) as ProcessingResult;
        
        if (!parsed.cleanNotes || !parsed.rawText) {
          throw new Error("The AI response was missing required fields.");
        }

        setResult(parsed);

        // Add to history
        const newHistoryItem: HistoryItem = {
          ...parsed,
          id: crypto.randomUUID(),
          fileName: fileName || 'unnamed_file',
          language: languageName,
          timestamp: Date.now(),
          fileData: fileData,
          fileType: fileType
        };
        setHistory(prev => [newHistoryItem, ...prev].slice(0, 10));
      } catch (parseErr) {
        console.error("JSON Parsing Error. Raw output:", textOutput);
        throw new Error("Failed to interpret the AI's response. Please try again.");
      }
    } catch (err: any) {
      console.error("Conversion error details:", err);
      const errorMessage = err.message || "Failed to process the file.";
      setError(`${errorMessage} Please ensure the file is readable and try again.`);
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadNotes = (notes: string, langCode: string) => {
    const element = document.createElement("a");
    const file = new Blob([notes], { type: 'text/plain' });
    element.href = URL.createObjectURL(file);
    element.download = `digital_notes_${langCode}.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  };

  const loadFromHistory = (item: HistoryItem) => {
    setFileData(item.fileData);
    setFileType(item.fileType);
    setFileName(item.fileName);
    setResult({ rawText: item.rawText, cleanNotes: item.cleanNotes });
    const lang = SUPPORTED_LANGUAGES.find(l => l.name === item.language);
    if (lang) setSelectedLanguage(lang.code);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const clearHistory = () => {
    if (window.confirm("Are you sure you want to clear your conversion history?")) {
      setHistory([]);
      localStorage.removeItem('scribemaster_history');
    }
  };

  const isPDF = fileType?.includes('pdf');

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans p-4 md:p-8">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <header className="mb-12 text-center">
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center justify-center p-3 bg-indigo-600 rounded-2xl mb-4 shadow-lg shadow-indigo-900/20"
          >
            <FileText className="text-white w-8 h-8" />
          </motion.div>
          <motion.h1 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="text-4xl font-bold tracking-tight text-slate-100 mb-2"
          >
            ScribeMaster
          </motion.h1>
          <p className="text-slate-400 text-lg">Handwritten Notes & Math to Digital Masterpieces</p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Upload & Preview (Span 4) */}
          <section className="lg:col-span-4 space-y-6">
            <div className="bg-slate-900 rounded-3xl p-6 border border-slate-800">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-semibold flex items-center gap-2">
                  <Upload className="w-5 h-5 text-indigo-400" />
                  Upload
                </h2>
                
                <div className="flex items-center gap-2 bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-700">
                  <Globe className="w-4 h-4 text-slate-500" />
                  <select 
                    value={selectedLanguage}
                    onChange={(e) => setSelectedLanguage(e.target.value)}
                    className="bg-transparent text-sm font-medium text-slate-300 focus:outline-none cursor-pointer"
                  >
                    {SUPPORTED_LANGUAGES.map(lang => (
                      <option key={lang.code} value={lang.code} className="bg-slate-900">{lang.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              
              <div 
                onClick={() => fileInputRef.current?.click()}
                className={`
                  border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all
                  ${fileData ? 'border-indigo-500/50 bg-indigo-900/10' : 'border-slate-800 hover:border-indigo-500/50 hover:bg-slate-800/50'}
                `}
              >
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  onChange={handleFileUpload} 
                  accept="image/*,application/pdf" 
                  className="hidden" 
                />
                
                {fileData ? (
                  <div className="relative group">
                    {isPDF ? (
                      <div className="py-8 bg-slate-800 rounded-lg flex flex-col items-center justify-center border border-slate-700">
                        <FileIcon className="w-12 h-12 text-indigo-400 mb-2" />
                        <p className="text-slate-300 font-medium px-4 truncate max-w-full text-xs">{fileName}</p>
                      </div>
                    ) : (
                      <img 
                        src={fileData} 
                        alt="Preview" 
                        className="max-h-48 mx-auto rounded-lg shadow-md border border-slate-700"
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-lg">
                      <p className="text-white text-sm font-medium">Change File</p>
                    </div>
                  </div>
                ) : (
                  <div className="py-6">
                    <div className="flex justify-center gap-4 mb-3">
                      <ImageIcon className="w-8 h-8 text-slate-700" />
                      <FileIcon className="w-8 h-8 text-slate-700" />
                    </div>
                    <p className="text-slate-400 text-sm font-medium">Click to upload</p>
                    <p className="text-slate-600 text-xs mt-1">Images or PDF</p>
                  </div>
                )}
              </div>

              {fileData && (
                <button
                  onClick={convertToDigital}
                  disabled={isProcessing}
                  className={`
                    w-full mt-6 py-4 rounded-xl font-bold text-white shadow-lg transition-all flex items-center justify-center gap-2
                    ${isProcessing ? 'bg-indigo-800 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] shadow-indigo-900/40'}
                  `}
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw className="w-5 h-5 animate-spin" />
                      Processing...
                    </>
                  ) : (
                    <>
                      <Type className="w-5 h-5" />
                      Convert
                    </>
                  )}
                </button>
              )}

              {error && (
                <div className="mt-4 p-4 bg-red-900/20 border border-red-900/30 rounded-xl flex items-start gap-3 text-red-400">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <p className="text-xs">{error}</p>
                </div>
              )}
            </div>

            {/* History Section */}
            <div className="bg-slate-900 rounded-3xl p-6 border border-slate-800">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <RefreshCw className="w-5 h-5 text-indigo-400" />
                  History
                </h2>
                {history.length > 0 && (
                  <button 
                    onClick={clearHistory}
                    className="text-xs text-slate-500 hover:text-red-400 transition-colors"
                  >
                    Clear All
                  </button>
                )}
              </div>
              
              <div className="space-y-3 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                {history.length === 0 ? (
                  <p className="text-slate-600 text-sm text-center py-8 italic">No history yet</p>
                ) : (
                  history.map((item) => (
                    <motion.div
                      key={item.id}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      onClick={() => loadFromHistory(item)}
                      className="p-3 rounded-xl border border-slate-800 hover:border-indigo-500/30 hover:bg-indigo-900/10 cursor-pointer transition-all group"
                    >
                      <div className="flex justify-between items-start mb-1">
                        <p className="text-sm font-semibold text-slate-300 truncate max-w-[150px]">{item.fileName}</p>
                        <span className="text-[10px] bg-indigo-900/40 text-indigo-300 px-1.5 py-0.5 rounded-md font-bold uppercase">
                          {SUPPORTED_LANGUAGES.find(l => l.name === item.language)?.code || 'en'}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 mb-2">
                        {new Date(item.timestamp).toLocaleDateString()} • {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                      <p className="text-[11px] text-slate-400 line-clamp-2 italic">
                        "{item.cleanNotes.substring(0, 60)}..."
                      </p>
                    </motion.div>
                  ))
                )}
              </div>
            </div>
          </section>

          {/* Right Column: Final Output (Span 8) */}
          <section className="lg:col-span-8 space-y-6">
            <div className="bg-slate-900 rounded-3xl p-6 border border-slate-800 h-full flex flex-col min-h-[600px]">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  Final Digital Notes
                </h2>
                {result && (
                  <button 
                    onClick={() => downloadNotes(result.cleanNotes, selectedLanguage)}
                    className="p-2 text-indigo-400 hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-2 text-sm font-medium"
                  >
                    <Download className="w-4 h-4" />
                    Download .txt
                  </button>
                )}
              </div>

              <div className="flex-1 bg-slate-950/50 rounded-2xl p-6 border border-slate-800 relative overflow-hidden">
                {!result && !isProcessing && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-600 p-8 text-center">
                    <div className="w-16 h-16 bg-slate-900 rounded-full flex items-center justify-center mb-4 border border-slate-800">
                      <FileText className="w-8 h-8" />
                    </div>
                    <p className="font-medium text-slate-500">No notes generated yet</p>
                    <p className="text-sm mt-1 text-slate-600">Upload a file or select from history to see results.</p>
                  </div>
                )}

                {isProcessing && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 backdrop-blur-sm z-10">
                    <div className="relative">
                      <div className="w-16 h-16 border-4 border-slate-800 border-t-indigo-500 rounded-full animate-spin"></div>
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-8 h-8 bg-indigo-500 rounded-full animate-pulse"></div>
                      </div>
                    </div>
                    <p className="mt-6 text-indigo-100 font-semibold">Analyzing handwriting...</p>
                    <p className="text-slate-400 text-sm">Applying AI correction models</p>
                  </div>
                )}

                {result && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="prose prose-invert prose-slate max-w-none whitespace-pre-wrap text-slate-300 leading-relaxed"
                  >
                    {result.cleanNotes}
                  </motion.div>
                )}
              </div>
              
              {/* Raw OCR Output (Conditional) */}
              <AnimatePresence>
                {result && (
                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 20 }}
                    className="mt-6 pt-6 border-t border-slate-800"
                  >
                    <h2 className="text-lg font-semibold mb-3 text-slate-400 flex items-center gap-2">
                      Raw OCR Output
                    </h2>
                    <div className="bg-slate-950 p-4 rounded-xl font-mono text-xs text-slate-500 whitespace-pre-wrap max-h-48 overflow-y-auto border border-slate-800">
                      {result.rawText}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </section>
        </div>

        {/* Footer Info */}
        <footer className="mt-12 text-center text-slate-600 text-sm">
          <p>Powered by Gemini 3.1 Neural Networks • Optimized for Handwriting & Math Recognition</p>
        </footer>
      </div>
      
      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #1e293b;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #334155;
        }
      `}</style>
    </div>
  );
}
