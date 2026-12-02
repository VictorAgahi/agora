import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Check,
  CheckCircle2,
  Navigation,
  ChevronRight,
  Store,
  MapPin,
  Sparkles,
  ArrowRight,
  X,
  Compass,
  MoveRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Eye,
  EyeOff,
  Search,
} from 'lucide-react';
import { Item } from '../types';
import {
  STORE_AISLES,
  StoreAisle,
  computeOptimizedRoute,
  computeRoutePath,
  detectAisle,
  OptimizedRouteStep,
  learnItemAisle,
} from '../utils/storeMapData';
import { roundedPath } from '../data/routing';
import { normalize } from '../data/dictionary';
import { triggerHaptic, playPopSound } from '../utils/feedback';

interface StoreMapProps {
  items: Item[];
  onToggle: (id: number) => void;
  onDelete?: (id: number) => void;
}

export const StoreMap: React.FC<StoreMapProps> = ({ items, onToggle }) => {
  const [selectedAisleId, setSelectedAisleId] = useState<string | null>(null);
  const [reassigningItem, setReassigningItem] = useState<Item | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'guided' | 'all'>('guided');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [, setForceRender] = useState(0);

  // Zoom & ViewBox State (Base: 0 0 1000 1000)
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [focusCenter, setFocusCenter] = useState<{ x: number; y: number }>({ x: 500, y: 500 });
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  // Listen to learned aisle updates to re-render in real time
  useEffect(() => {
    const handleLearned = () => setForceRender((n) => n + 1);
    window.addEventListener('agora:aisle_learned', handleLearned);
    return () => window.removeEventListener('agora:aisle_learned', handleLearned);
  }, []);

  // Compute optimal route based on active shopping list
  const routeSteps = useMemo(() => computeOptimizedRoute(items), [items]);

  // Map aisleId to step data for instant lookup
  const stepByAisleId = useMemo(() => {
    const map = new Map<string, OptimizedRouteStep>();
    for (const step of routeSteps) {
      map.set(step.aisle.id, step);
    }
    return map;
  }, [routeSteps]);

  // First non-completed step is the "current" step to visit
  const currentStep = useMemo(() => {
    return routeSteps.find((s) => !s.allCompleted) || routeSteps[0] || null;
  }, [routeSteps]);

  const selectedStep = useMemo(() => {
    if (!selectedAisleId) return currentStep;
    return stepByAisleId.get(selectedAisleId) || null;
  }, [selectedAisleId, currentStep, stepByAisleId]);

  const selectedAisle = useMemo(() => {
    if (selectedAisleId) {
      return STORE_AISLES.find((a) => a.id === selectedAisleId) || null;
    }
    return selectedStep?.aisle || null;
  }, [selectedAisleId, selectedStep]);

  // Tracé réel entrée → rayons → caisses, calculé dans les allées (jamais à travers les gondoles)
  const pathD = useMemo(() => roundedPath(computeRoutePath(routeSteps)), [routeSteps]);

  const totalSteps = routeSteps.length;
  const completedSteps = routeSteps.filter((s) => s.allCompleted).length;
  const progressPercent = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;

  // Compute responsive dynamic SVG ViewBox
  const computedViewBox = useMemo(() => {
    if (zoomLevel <= 1) {
      return '0 0 1000 1000';
    }
    const baseW = 1000;
    const baseH = 1000;
    const w = baseW / zoomLevel;
    const h = baseH / zoomLevel;

    // Center around focusCenter and clamp within store boundary
    const x = Math.max(0, Math.min(baseW - w, focusCenter.x - w / 2));
    const y = Math.max(0, Math.min(baseH - h, focusCenter.y - h / 2));

    return `${x} ${y} ${w} ${h}`;
  }, [zoomLevel, focusCenter]);

  // Reset to 100% full view
  const handleResetView = () => {
    triggerHaptic(15);
    setZoomLevel(1);
    setFocusCenter({ x: 500, y: 500 });
  };

  // Zoom In
  const handleZoomIn = () => {
    triggerHaptic(15);
    setZoomLevel((z) => Math.min(2.4, +(z + 0.4).toFixed(2)));
  };

  // Zoom Out
  const handleZoomOut = () => {
    triggerHaptic(15);
    setZoomLevel((z) => {
      const next = Math.max(1, +(z - 0.4).toFixed(2));
      if (next === 1) setFocusCenter({ x: 500, y: 500 });
      return next;
    });
  };

  // Pan dragging handler for zoomed view
  const handlePointerDown = (e: React.PointerEvent) => {
    if (zoomLevel <= 1) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX, y: e.clientY });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || zoomLevel <= 1) return;
    const rect = mapContainerRef.current?.getBoundingClientRect();
    const widthPx = rect?.width || 360;
    const scale = (1000 / widthPx) / zoomLevel;
    const dx = (e.clientX - dragStart.x) * scale;
    const dy = (e.clientY - dragStart.y) * scale;

    setDragStart({ x: e.clientX, y: e.clientY });
    setFocusCenter((c) => ({
      x: Math.max(100, Math.min(900, c.x - dx)),
      y: Math.max(100, Math.min(900, c.y - dy)),
    }));
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  // Handle reassigning an item to another aisle (Self-improving AI learning)
  const handleSelectNewAisle = async (targetAisle: StoreAisle) => {
    if (!reassigningItem) return;

    triggerHaptic(30);
    playPopSound('check');

    const itemName = reassigningItem.name;
    await learnItemAisle(itemName, targetAisle.id);

    setReassigningItem(null);
    setSelectedAisleId(targetAisle.id);
    setToastMessage(`Appris ! "${itemName}" sera toujours placé à "${targetAisle.name}" 🎯`);

    setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  };

  // Filtered aisles based on search
  const searchedAisleIds = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const q = normalize(searchQuery);
    const matches = new Set<string>();
    for (const a of STORE_AISLES) {
      if (
        normalize(a.name).includes(q) ||
        normalize(a.shortLabel).includes(q) ||
        normalize(a.category).includes(q) ||
        a.keywords.some((k) => normalize(k).includes(q))
      ) {
        matches.add(a.id);
      }
    }
    return matches;
  }, [searchQuery]);

  return (
    <div className="space-y-3.5 select-none w-full max-w-full overflow-hidden">
      {/* Toast notification for learned changes */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[90%] p-3.5 bg-emerald-950/95 border border-emerald-500/50 rounded-2xl shadow-2xl text-emerald-200 text-xs flex items-center gap-2.5 animate-in fade-in slide-in-from-bottom-4">
          <Sparkles className="w-4 h-4 text-emerald-400 shrink-0 animate-spin" />
          <span className="flex-1 font-medium">{toastMessage}</span>
          <button onClick={() => setToastMessage(null)} className="text-emerald-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Route Navigation Top Banner Card */}
      {totalSteps > 0 ? (
        <div className="bg-gradient-to-r from-emerald-950/50 via-zinc-900/90 to-zinc-900/60 border border-emerald-800/40 rounded-3xl p-3 sm:p-4 shadow-xl min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2.5 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0 shadow-inner">
                <Navigation className="w-4 h-4 sm:w-5 sm:h-5 animate-pulse" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] sm:text-xs font-semibold text-emerald-400 uppercase tracking-wider">
                    Parcours Optimisé
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700/60 font-mono">
                    {completedSteps}/{totalSteps}
                  </span>
                </div>
                <h3 className="text-xs sm:text-sm font-bold text-white mt-0.5 truncate">
                  {currentStep && !currentStep.allCompleted ? (
                    <span className="flex items-center gap-1 truncate">
                      <span className="text-zinc-400">Prochain :</span>
                      <span className="text-emerald-300 font-extrabold truncate">
                        {currentStep.aisle.emoji} {currentStep.aisle.shortLabel}
                      </span>
                    </span>
                  ) : (
                    <span className="text-emerald-300 truncate">Direction les caisses 🛒</span>
                  )}
                </h3>
              </div>
            </div>

            {/* Quick step action button */}
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (currentStep) {
                    triggerHaptic(20);
                    setSelectedAisleId(currentStep.aisle.id);
                  }
                }}
                className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 shadow-md shadow-emerald-700/30 active:scale-95 transition"
              >
                <span>Localiser</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Progress bar */}
          <div className="w-full bg-zinc-800/80 rounded-full h-1.5 mt-3 overflow-hidden">
            <div
              className="bg-emerald-500 h-full rounded-full transition-all duration-500 ease-out shadow-sm shadow-emerald-400/50"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-3xl bg-zinc-900/60 border border-zinc-800/80 text-center py-6">
          <Store className="w-8 h-8 text-zinc-500 mx-auto mb-2" />
          <p className="text-xs text-zinc-300 font-medium">Aucun article dans la liste</p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Ajoute des articles pour voir le tracé optimisé sur le plan 2D !
          </p>
        </div>
      )}

      {/* Architect-Grade 2D Supermarket Canvas Card */}
      <div className="relative bg-zinc-950 border border-zinc-800/80 rounded-3xl overflow-hidden shadow-2xl w-full min-w-0">
        {/* Compact Responsive Header */}
        <div className="p-2.5 sm:p-3 bg-zinc-900/90 border-b border-zinc-800/80 backdrop-blur-md flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shrink-0">
              <MapPin className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs font-bold text-zinc-100 truncate">Plan du magasin</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono shrink-0 hidden xs:inline">
              Plan type
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Search Toggle */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setSearchOpen((o) => !o);
              }}
              title="Chercher un rayon"
              className={`p-1.5 rounded-xl border text-xs transition ${
                searchOpen || searchQuery
                  ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                  : 'bg-zinc-800/80 border-zinc-700/60 text-zinc-300 hover:text-white'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
            </button>

            {/* View Mode Toggle: Guided vs All */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setViewMode((m) => (m === 'guided' ? 'all' : 'guided'));
              }}
              title={viewMode === 'guided' ? 'Afficher tous les rayons' : 'Afficher seulement mes rayons'}
              className={`px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1 transition ${
                viewMode === 'guided'
                  ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                  : 'bg-zinc-800/80 border-zinc-700/60 text-zinc-300 hover:text-white'
              }`}
            >
              {viewMode === 'guided' ? (
                <>
                  <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400" />
                  <span className="text-[11px] sm:text-xs">Mes rayons</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-zinc-400" />
                  <span className="text-[11px] sm:text-xs">Tous</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Expandable Search Input Bar */}
        {searchOpen && (
          <div className="p-2 bg-zinc-900 border-b border-zinc-800/80 flex items-center gap-2 animate-in fade-in slide-in-from-top-1 duration-150">
            <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0 ml-1" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Chercher boeuf, pâtes, yaourts, boulangerie..."
              className="flex-1 bg-zinc-950/80 border border-zinc-800 rounded-xl px-2.5 py-1 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* 2D Architectural Canvas Container */}
        <div
          ref={mapContainerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`relative w-full aspect-square bg-[#070a12] overflow-hidden select-none ${
            zoomLevel > 1 ? 'cursor-grab active:cursor-grabbing touch-none' : ''
          }`}
        >
          {/* Floating Map Controls Toolbar inside canvas */}
          <div className="absolute bottom-3 right-3 z-10 flex flex-col bg-zinc-900/90 backdrop-blur-md border border-zinc-700/80 rounded-2xl p-1 shadow-2xl space-y-1">
            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoomLevel >= 2.4}
              title="Zoomer"
              className="p-1.5 rounded-xl hover:bg-zinc-800 text-zinc-300 hover:text-white disabled:opacity-30 transition active:scale-95"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoomLevel <= 1}
              title="Dézoomer"
              className="p-1.5 rounded-xl hover:bg-zinc-800 text-zinc-300 hover:text-white disabled:opacity-30 transition active:scale-95"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            {zoomLevel > 1 && (
              <button
                type="button"
                onClick={handleResetView}
                title="Vue complète"
                className="p-1.5 rounded-xl hover:bg-zinc-800 text-emerald-400 hover:text-white transition active:scale-95 border-t border-zinc-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <svg
            viewBox={computedViewBox}
            className="w-full h-full block select-none"
            preserveAspectRatio="xMidYMid meet"
          >
            <defs>
              <pattern id="floorGrid" width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#111a2b" strokeWidth="0.7" />
              </pattern>
              <filter id="routeGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Sol + murs */}
            <rect width="1000" height="1000" fill="#070a12" />
            <rect x="30" y="30" width="940" height="930" rx="14" fill="url(#floorGrid)" stroke="#334155" strokeWidth="3" />

            {/* Entrée */}
            <g pointerEvents="none">
              <rect x="640" y="954" width="120" height="12" rx="3" fill="#3b82f6" />
              <text x="700" y="944" fill="#60a5fa" fontSize="11" fontWeight="800" textAnchor="middle" letterSpacing="1.5">
                ▲ ENTRÉE
              </text>
            </g>

            {/* Rayons */}
            {STORE_AISLES.map((aisle) => {
              const step = stepByAisleId.get(aisle.id);
              const hasItems = !!step && step.items.length > 0;
              const done = hasItems && step.allCompleted;
              const isSelected = selectedAisle?.id === aisle.id;
              const isCurrent = currentStep?.aisle.id === aisle.id && !done;
              const isDimmed = viewMode === 'guided' && !hasItems && !isSelected;
              const isSearched = searchedAisleIds ? searchedAisleIds.has(aisle.id) : false;
              const vertical = aisle.height > aisle.width * 1.4;
              const cx = aisle.x + aisle.width / 2;
              const cy = aisle.y + aisle.height / 2;
              const label = `${aisle.emoji} ${aisle.shortLabel}`;
              const avail = (vertical ? aisle.height : aisle.width) - 12;
              const fontSize = Math.min(13, avail / (label.length * 0.6));
              const showText = fontSize >= 8.5;
              const isCheckout = aisle.id === 'caisses';

              return (
                <g
                  key={aisle.id}
                  onClick={() => {
                    triggerHaptic(20);
                    setSelectedAisleId(aisle.id);
                  }}
                  className="cursor-pointer"
                  opacity={isDimmed && !isSearched ? 0.4 : 1}
                >
                  {(isSelected || isSearched || isCurrent) && (
                    <rect
                      x={aisle.x - 4}
                      y={aisle.y - 4}
                      width={aisle.width + 8}
                      height={aisle.height + 8}
                      rx={9}
                      fill="none"
                      stroke={isSelected ? '#ffffff' : '#34d399'}
                      strokeWidth="2.5"
                      className={isSelected ? '' : 'animate-pulse'}
                    />
                  )}
                  <rect
                    x={aisle.x}
                    y={aisle.y}
                    width={aisle.width}
                    height={aisle.height}
                    rx={6}
                    fill={aisle.accent}
                    fillOpacity={isDimmed ? 0.06 : done ? 0.1 : 0.26}
                    stroke={aisle.accent}
                    strokeOpacity={isDimmed ? 0.35 : 0.9}
                    strokeWidth="1.5"
                  />

                  {/* modules de gondole */}
                  {!isCheckout && (
                    <g stroke={aisle.accent} strokeOpacity="0.22" strokeWidth="1" pointerEvents="none">
                      {vertical
                        ? Array.from({ length: Math.max(0, Math.floor(aisle.height / 50) - 1) }, (_, i) => (
                            <line
                              key={i}
                              x1={aisle.x + 4}
                              x2={aisle.x + aisle.width - 4}
                              y1={aisle.y + (i + 1) * (aisle.height / Math.floor(aisle.height / 50))}
                              y2={aisle.y + (i + 1) * (aisle.height / Math.floor(aisle.height / 50))}
                            />
                          ))
                        : Array.from({ length: Math.max(0, Math.floor(aisle.width / 50) - 1) }, (_, i) => (
                            <line
                              key={i}
                              y1={aisle.y + 4}
                              y2={aisle.y + aisle.height - 4}
                              x1={aisle.x + (i + 1) * (aisle.width / Math.floor(aisle.width / 50))}
                              x2={aisle.x + (i + 1) * (aisle.width / Math.floor(aisle.width / 50))}
                            />
                          ))}
                    </g>
                  )}

                  {/* lignes de caisses */}
                  {isCheckout &&
                    Array.from({ length: 6 }, (_, i) => (
                      <rect
                        key={i}
                        x={aisle.x + 14 + i * 60}
                        y={aisle.y + 8}
                        width="44"
                        height="14"
                        rx="3"
                        fill="#0f172a"
                        stroke="#475569"
                        pointerEvents="none"
                      />
                    ))}

                  {/* étiquette */}
                  {showText && (
                    <text
                      x={cx}
                      y={isCheckout ? aisle.y + aisle.height - 12 : cy}
                      transform={vertical ? `rotate(-90 ${cx} ${cy})` : undefined}
                      fill={isDimmed ? '#64748b' : '#f1f5f9'}
                      fontSize={fontSize}
                      fontWeight="700"
                      textAnchor="middle"
                      dominantBaseline="central"
                      pointerEvents="none"
                    >
                      {label}
                    </text>
                  )}
                  {!showText && (
                    <text x={cx} y={cy} fontSize="14" textAnchor="middle" dominantBaseline="central" pointerEvents="none">
                      {aisle.emoji}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Tracé dans les allées */}
            {pathD && (
              <g pointerEvents="none">
                <path d={pathD} fill="none" stroke="#059669" strokeWidth="9" opacity="0.35" strokeLinejoin="round" strokeLinecap="round" filter="url(#routeGlow)" />
                <path
                  d={pathD}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="3.5"
                  strokeDasharray="12 10"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="animate-route-flow"
                />
              </g>
            )}

            {/* Pastilles d'étapes (dans l'allée, devant le rayon) */}
            {routeSteps.map((step) => {
              const isCurrent = currentStep?.aisle.id === step.aisle.id && !step.allCompleted;
              return (
                <g
                  key={step.aisle.id}
                  transform={`translate(${step.aisle.waypoint.x}, ${step.aisle.waypoint.y})`}
                  pointerEvents="none"
                >
                  {isCurrent && <circle r="19" fill="#10b981" opacity="0.3" className="animate-ping" />}
                  <circle
                    r="12"
                    fill={step.allCompleted ? '#10b981' : '#090d16'}
                    stroke={step.allCompleted ? '#a7f3d0' : '#34d399'}
                    strokeWidth="2.2"
                  />
                  <text y="0.5" fill={step.allCompleted ? '#052e16' : '#6ee7b7'} fontSize="12" fontWeight="900" textAnchor="middle" dominantBaseline="central">
                    {step.allCompleted ? '✓' : step.stepNumber}
                  </text>
                </g>
              );
            })}

            {/* Caddie sur l'étape en cours */}
            {currentStep && !currentStep.allCompleted && (
              <g
                transform={`translate(${currentStep.aisle.waypoint.x}, ${currentStep.aisle.waypoint.y - 30})`}
                className="animate-bounce"
                pointerEvents="none"
              >
                <rect x="-14" y="-14" width="28" height="28" rx="9" fill="#10b981" stroke="#fff" strokeWidth="2" />
                <text y="1" fontSize="15" textAnchor="middle" dominantBaseline="central">
                  🛒
                </text>
              </g>
            )}
          </svg>
        </div>
      </div>

      {/* Selected Aisle Drawer / Checklist Panel */}
      {selectedAisle && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-3.5 sm:p-5 shadow-2xl transition-all animate-in fade-in slide-in-from-bottom-2 w-full max-w-full overflow-hidden">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800/80 gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center justify-center font-bold text-lg shadow-inner shrink-0">
                {selectedAisle.emoji}
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-sm font-bold text-white flex items-center gap-1.5 truncate">
                  <span className="truncate">{selectedAisle.name}</span>
                  {selectedStep && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-emerald-400 border border-zinc-700/60 font-mono shrink-0">
                      #{selectedStep.stepNumber}
                    </span>
                  )}
                </h4>
                <p className="text-[11px] text-zinc-400 truncate">
                  {selectedStep
                    ? `${selectedStep.items.length} article(s) à récupérer`
                    : 'Rayon vide (aucun article dans la liste)'}
                </p>
              </div>
            </div>

            <button
              onClick={() => setSelectedAisleId(null)}
              className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition shrink-0"
              aria-label="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* List of items in this specific aisle */}
          {selectedStep && selectedStep.items.length > 0 ? (
            <div className="space-y-2 mt-3 max-h-60 overflow-y-auto pr-1">
              {selectedStep.items.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between p-2.5 sm:p-3 rounded-2xl border transition-all duration-150 gap-2 min-w-0 ${
                    item.completed
                      ? 'bg-zinc-950/40 border-zinc-900 text-zinc-500 opacity-60'
                      : 'bg-zinc-800/70 hover:bg-zinc-800 border-zinc-700/60 text-white shadow-sm'
                  }`}
                >
                  <div
                    onClick={() => onToggle(item.id)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                  >
                    <div
                      className={`w-5 h-5 sm:w-6 sm:h-6 rounded-lg flex items-center justify-center border transition-all shrink-0 ${
                        item.completed
                          ? 'bg-emerald-500 border-emerald-500 text-zinc-950 shadow-sm'
                          : 'border-zinc-600 bg-zinc-900/60'
                      }`}
                    >
                      {item.completed && <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[3]" />}
                    </div>

                    <div className="truncate flex-1 min-w-0">
                      <span
                        className={`text-xs sm:text-sm font-medium truncate block ${
                          item.completed ? 'line-through text-zinc-500' : 'text-zinc-100'
                        }`}
                      >
                        {item.name}
                      </span>
                      {!detectAisle(item).confident && (
                        <span className="text-[10px] text-amber-400/90">Rayon à vérifier — appuie sur « Déplacer » si ce n'est pas le bon</span>
                      )}
                    </div>

                    {item.quantity && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-zinc-700/50 text-emerald-300 font-mono shrink-0">
                        {item.quantity}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Auto-learning reassign button */}
                    <button
                      type="button"
                      onClick={() => setReassigningItem(item)}
                      title="Mauvais rayon ? Corriger et mémoriser pour toujours"
                      className="px-2 py-1 rounded-lg bg-zinc-900/80 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 border border-zinc-700/50 text-[10px] font-medium flex items-center gap-1 transition active:scale-95"
                    >
                      <MoveRight className="w-3 h-3 text-emerald-400" />
                      <span className="hidden xs:inline">Déplacer</span>
                    </button>

                    {item.completed ? (
                      <span className="text-[10px] text-emerald-400 font-medium flex items-center gap-0.5">
                        <CheckCircle2 className="w-3 h-3" />
                        <span className="hidden xs:inline">Pris</span>
                      </span>
                    ) : (
                      <span className="text-[10px] sm:text-[11px] text-zinc-400 font-medium">À prendre</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-4 text-center text-xs text-zinc-500">
              Aucun article à prendre dans ce rayon.
            </div>
          )}

          {/* Quick jump to next step button */}
          {selectedStep && (
            <div className="mt-3 pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-2 min-w-0">
              <span className="text-[11px] text-zinc-500 flex items-center gap-1 truncate">
                <Sparkles className="w-3 h-3 text-emerald-400 shrink-0" />
                <span className="truncate">{selectedStep.allCompleted ? 'Rayon terminé !' : 'Cochez au fur et à mesure'}</span>
              </span>

              {routeSteps.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const currentIndex = routeSteps.findIndex((s) => s.aisle.id === selectedAisle.id);
                    const nextIndex = (currentIndex + 1) % routeSteps.length;
                    setSelectedAisleId(routeSteps[nextIndex].aisle.id);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1 transition active:scale-95 shrink-0"
                >
                  <span>Rayon suivant</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal: Self-Improving Reassign Aisle Picker */}
      {reassigningItem && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-3 animate-in fade-in duration-200">
          <div className="bg-zinc-900 border border-zinc-700/80 rounded-3xl max-w-lg w-full max-h-[85vh] overflow-hidden flex flex-col shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider flex items-center gap-1">
                    <Compass className="w-3.5 h-3.5" />
                    Apprentissage automatique
                  </span>
                </div>
                <h3 className="text-sm font-bold text-white mt-0.5">
                  Où se trouve "{reassigningItem.name}" dans ton magasin ?
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Agora s'en souviendra pour toujours (sur ton écran et pour Hermes).
                </p>
              </div>
              <button
                onClick={() => setReassigningItem(null)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Aisle Selection Grid */}
            <div className="p-3 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
              {STORE_AISLES.filter((a) => a.id !== 'caisses').map((aisle) => (
                <button
                  key={aisle.id}
                  onClick={() => handleSelectNewAisle(aisle)}
                  className="flex items-center gap-3 p-3 rounded-2xl bg-zinc-800/60 hover:bg-emerald-950/40 hover:border-emerald-500/50 border border-zinc-700/50 text-left transition group active:scale-[0.98]"
                >
                  <span className="text-2xl p-2 rounded-xl bg-zinc-900/80 border border-zinc-700/40 shrink-0 group-hover:scale-110 transition-transform">
                    {aisle.emoji}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-zinc-100 group-hover:text-emerald-300 truncate">
                      {aisle.name}
                    </div>
                    <div className="text-[10px] text-zinc-400 truncate">
                      {aisle.category}
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <div className="p-3 bg-zinc-950/60 border-t border-zinc-800 text-center text-[11px] text-zinc-500">
              💡 Le choix sera sauvegardé instantanément dans la base de données.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
