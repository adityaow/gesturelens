

import React, { useState, useRef, useEffect, useCallback } from 'react';
// FIX: The default import is a module namespace, not the class itself.
import HandsModule from '@mediapipe/hands';
import type { Results as HandsResults, Hands } from '@mediapipe/hands';
// FIX: Use a default import for camera_utils as well, to match the CDN module structure.
import CameraUtils from '@mediapipe/camera_utils';
import { analyzeImageWithGrounding } from './services/geminiService';
import { HandRenderer } from './components/HandRenderer';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// --- TYPES ---
type Point = { x: number; y: number };
type AppState = 'LOADING' | 'IDLE' | 'SELECTING' | 'ANALYZING' | 'RESULT' | 'ERROR';
// FIX: Update GroundingChunk type to allow for optional uri and title properties,
// matching the type from the @google/genai library.
type GroundingChunk = {
  web?: { uri?: string; title?: string };
  maps?: { uri?: string; title?: string };
};

// --- HELPER COMPONENTS ---

const CloseIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"></line>
    <line x1="6" y1="6" x2="18" y2="18"></line>
  </svg>
);

// Added transition class for smoother appearance changes.
const Hud: React.FC<{ message: string; isLoading?: boolean }> = ({ message, isLoading }) => (
  <div className="absolute bottom-8 left-1/2 -translate-x-1/2 bg-black/60 text-white px-6 py-3 rounded-full shadow-lg backdrop-blur-md border border-cyan-300/20 z-30 flex items-center space-x-4 transition-opacity duration-300">
    {isLoading && <div className="w-5 h-5 border-2 border-cyan-300 border-t-transparent rounded-full animate-spin"></div>}
    <p className="text-lg font-medium tracking-wide">{message}</p>
  </div>
);

interface InfoCardProps {
  result: { text: string; sources: GroundingChunk[] } | null;
  position: Point;
  onClose: () => void;
  closeButtonRef: React.RefObject<HTMLButtonElement>;
}

const InfoCard: React.FC<InfoCardProps> = ({ result, position, onClose, closeButtonRef }) => {
  if (!result) return null;
  return (
    <div
      className="absolute bg-gray-900/80 backdrop-blur-lg border border-cyan-400/50 rounded-2xl shadow-2xl shadow-cyan-500/10 text-white w-[90vw] max-w-md max-h-[70vh] overflow-y-auto z-40 p-1 transition-all duration-300"
      style={{ top: `${position.y}px`, left: `${position.x}px` }}
    >
      <div className="p-5">
        <button
          ref={closeButtonRef}
          onClick={onClose}
          className="absolute top-3 right-3 w-8 h-8 bg-black/50 rounded-full flex items-center justify-center hover:bg-cyan-400/50 transition-colors"
          aria-label="Close"
        >
          <CloseIcon className="w-5 h-5" />
        </button>
        <div className="prose prose-invert prose-sm max-w-none">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{result.text}</ReactMarkdown>
        </div>
        {result.sources.length > 0 && (
          <div className="mt-4 pt-4 border-t border-cyan-400/20">
            <h3 className="text-sm font-semibold text-cyan-300 mb-2">Sources:</h3>
            <div className="flex flex-col space-y-2">
              {result.sources.map((source, index) => {
                const link = source.web || source.maps;
                // FIX: Add a check for link and link.uri to prevent rendering invalid links
                // and to satisfy TypeScript's requirement for a non-undefined href.
                return link && link.uri ? (
                  <a
                    key={index}
                    href={link.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-gray-300 hover:text-cyan-300 truncate transition-colors"
                  >
                    {link.title || link.uri}
                  </a>
                ) : null;
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const PermissionErrorOverlay: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
    <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center z-50 text-center p-4">
      <div className="bg-gray-900/50 border border-red-500/50 rounded-2xl p-8 shadow-2xl shadow-red-500/10 max-w-md">
          <svg className="w-16 h-16 text-red-500 mx-auto mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <h2 className="text-2xl font-bold text-white mb-2">Camera Access Required</h2>
          <p className="text-gray-300 mb-6">{message}</p>
          <button
            onClick={onRetry}
            className="bg-cyan-500 text-white font-bold py-3 px-6 rounded-lg transition-transform transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-cyan-300"
          >
            Retry Initialization
          </button>
          <p className="text-xs text-gray-500 mt-4">You may need to grant camera permissions in your browser's site settings.</p>
      </div>
    </div>
  );

// --- GEOMETRY UTILS ---
const getDistance = (p1: Point, p2: Point): number => Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));

const App: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const handsRef = useRef<Hands | null>(null);
  const cameraRef = useRef<any | null>(null);

  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [appState, setAppState] = useState<AppState>('LOADING');
  const [statusMessage, setStatusMessage] = useState('Initializing...');
  const [landmarks, setLandmarks] = useState<any[]>([]);
  const [highlightPath, setHighlightPath] = useState<Point[]>([]);
  const [geminiResult, setGeminiResult] = useState<{ text: string; sources: GroundingChunk[] } | null>(null);
  const [resultPosition, setResultPosition] = useState<Point>({ x: 0, y: 0 });

  const wasPinchingRef = useRef(false);
  // FIX: The error "Expected 1 arguments, but got 0" likely stems from a subtle type
  // inference issue with `useRef()`. Providing an explicit `null` initial value helps
  // TypeScript resolve the correct overload for `useRef` and makes the ref's initial
  // state clear, preventing potential errors even if the line number was misleading.
  const onResultsRef = useRef<((results: HandsResults) => void) | null>(null);

  const handleSearch = useCallback(async (path: Point[]) => {
    if (path.length < 10 || !videoRef.current) {
        setAppState('IDLE');
        setStatusMessage('Selection too small. Try again.');
        setHighlightPath([]);
        return;
    }
  
    setAppState('ANALYZING');
    setStatusMessage('Analyzing...');
  
    const canvas = document.createElement('canvas');
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
  
    ctx.drawImage(videoRef.current, 0, 0, dimensions.width, dimensions.height);
  
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    path.forEach(p => {
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
    });
    
    const padding = 30;
    minX = Math.max(0, minX - padding); minY = Math.max(0, minY - padding);
    maxX = Math.min(dimensions.width, maxX + padding); maxY = Math.min(dimensions.height, maxY + padding);

    const cropWidth = maxX - minX;
    const cropHeight = maxY - minY;
  
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = cropWidth;
    tempCanvas.height = cropHeight;
    const tempCtx = tempCanvas.getContext('2d');
    if (!tempCtx) return;
  
    tempCtx.drawImage(canvas, minX, minY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
    const base64Data = tempCanvas.toDataURL('image/jpeg').split(',')[1];
  
    try {
      const analyzeFn = (coords?: { latitude: number; longitude: number; }) => 
        analyzeImageWithGrounding(base64Data, coords);

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const result = await analyzeFn(position.coords);
          setGeminiResult(result);
          setResultPosition({ x: minX, y: minY });
          setAppState('RESULT');
        },
        async () => { // Geolocation failed
          const result = await analyzeFn();
          setGeminiResult(result);
          setResultPosition({ x: minX, y: minY });
          setAppState('RESULT');
        },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
      );
    } catch (error) {
      console.error("Analysis failed:", error);
      setAppState('IDLE');
      setStatusMessage('Analysis failed. Try again.');
    }
    setHighlightPath([]);
  }, [dimensions]);

  useEffect(() => {
    onResultsRef.current = (results: HandsResults) => {
      if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
        setLandmarks([]);
        if (appState === 'IDLE') setStatusMessage('Show your hand');
        return;
      }
  
      const handLandmarks = results.multiHandLandmarks[0];
      setLandmarks(handLandmarks);
  
      const { width, height } = dimensions;
      if (width === 0 || height === 0) return;

      const getPoint = (index: number): Point => ({ x: handLandmarks[index].x * width, y: handLandmarks[index].y * height });
      const thumbTip = getPoint(4);
      const indexTip = getPoint(8);
  
      const pinchDistance = getDistance(thumbTip, indexTip);
      const isPinching = pinchDistance < Math.min(width, height) * 0.08;
      const pinchStarted = isPinching && !wasPinchingRef.current;
  
      switch (appState) {
        case 'IDLE':
          setStatusMessage('Pinch to select an object');
          if (pinchStarted) {
            setAppState('SELECTING');
            setHighlightPath([indexTip]);
          }
          break;
        case 'SELECTING':
          setStatusMessage('Point to highlight, pinch again to search');
          if (pinchStarted) {
            handleSearch(highlightPath);
          } else {
            setHighlightPath(path => [...path, indexTip]);
          }
          break;
        case 'RESULT':
            if (pinchStarted && closeButtonRef.current) {
                const rect = closeButtonRef.current.getBoundingClientRect();
                if (indexTip.x > rect.left && indexTip.x < rect.right && indexTip.y > rect.top && indexTip.y < rect.bottom) {
                    setGeminiResult(null);
                    setAppState('IDLE');
                    setStatusMessage('Pinch to select an object');
                }
            }
            break;
      }
      wasPinchingRef.current = isPinching;
    };
  });
  
  const initializeApp = useCallback(async () => {
    setAppState('LOADING');
    setStatusMessage('Initializing...');

    const videoEl = videoRef.current;
    if (!videoEl) {
      setAppState('ERROR');
      setStatusMessage('Video element not found. Please refresh.');
      return;
    }

    if (!handsRef.current) {
      const hands = new HandsModule.Hands({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
      });
      hands.setOptions({
        maxNumHands: 1,
        modelComplexity: 1,
        minDetectionConfidence: 0.7,
        minTrackingConfidence: 0.7,
      });
      hands.onResults((results) => {
        onResultsRef.current?.(results);
      });
      handsRef.current = hands;
    }

    if (cameraRef.current) {
      cameraRef.current.stop();
    }

    cameraRef.current = new CameraUtils.Camera(videoEl, {
      onFrame: async () => {
        if (videoEl && videoEl.readyState >= 3 && handsRef.current) {
          await handsRef.current.send({ image: videoEl });
        }
      },
      width: 1280,
      height: 720,
    });

    try {
      await cameraRef.current.start();
      setAppState('IDLE');
      setStatusMessage('Pinch to select an object');
    } catch (e) {
      console.error("Failed to start camera:", e);
      let message = 'An unknown error occurred while starting the camera.';
      if (e instanceof Error) {
        if (e.name === 'NotAllowedError') {
          message = 'Permission denied. Please enable camera access in your browser settings and try again.';
        } else if (e.name === 'NotFoundError') {
          message = 'No camera found. Please ensure a camera is connected and enabled.';
        } else {
          message = `Could not start camera: ${e.message}`;
        }
      }
      setAppState('ERROR');
      setStatusMessage(message);
    }
  }, []);

  useEffect(() => {
    initializeApp();

    const handleResize = () => {
      if (videoRef.current) {
        setDimensions({ width: videoRef.current.offsetWidth, height: videoRef.current.offsetHeight });
      }
    };

    const videoEl = videoRef.current;
    videoEl?.addEventListener('loadedmetadata', handleResize);
    window.addEventListener('resize', handleResize);

    return () => {
      videoEl?.removeEventListener('loadedmetadata', handleResize);
      window.removeEventListener('resize', handleResize);
      cameraRef.current?.stop();
      handsRef.current?.close();
    };
  }, [initializeApp]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (appState === 'SELECTING' && highlightPath.length > 1) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(56, 189, 248, 1)';
      ctx.shadowBlur = 15;
      ctx.beginPath();
      ctx.moveTo(highlightPath[0].x, highlightPath[0].y);
      for (let i = 1; i < highlightPath.length; i++) ctx.lineTo(highlightPath[i].x, highlightPath[i].y);
      ctx.stroke();
    }
  }, [highlightPath, appState, dimensions]);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-black">
      {appState === 'ERROR' ? (
        <PermissionErrorOverlay message={statusMessage} onRetry={initializeApp} />
      ) : (
        <>
          <video ref={videoRef} className="absolute top-0 left-0 w-full h-full object-cover transform scaleX-[-1]" playsInline autoPlay muted></video>
          <canvas ref={canvasRef} width={dimensions.width} height={dimensions.height} className="absolute top-0 left-0 w-full h-full object-cover"></canvas>
          
          <div className="absolute top-0 left-0 w-full h-full pointer-events-none">
            <HandRenderer landmarks={landmarks} width={dimensions.width} height={dimensions.height} />
          </div>

          <div className="absolute top-4 left-4 text-white bg-black/50 px-4 py-2 rounded-lg z-30">
            <h1 className="text-2xl font-bold tracking-wider">GestureLens <span className="text-cyan-300">XR</span></h1>
          </div>
          
          {appState !== 'RESULT' && appState !== 'ANALYZING' && <Hud message={statusMessage} isLoading={appState === 'LOADING'} />}
          {appState === 'ANALYZING' && <Hud message={statusMessage} isLoading={true} />}

          <InfoCard
            result={geminiResult}
            position={resultPosition}
            onClose={() => {
                setGeminiResult(null);
                setAppState('IDLE');
                setStatusMessage('Pinch to select an object');
            }}
            closeButtonRef={closeButtonRef}
          />
        </>
      )}
    </div>
  );
};

export default App;
