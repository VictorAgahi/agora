import React from 'react';
import {
  OptimizedRouteStep,
  STORE_AISLES,
  STORE_FLOOR_POLYGON,
  STORE_H,
  STORE_MARKERS,
  STORE_W,
  STORE_WALLS,
} from '../utils/storeMapData';

export interface StoreMapSvgProps {
  viewBox?: string;
  stepByAisleId: Map<string, OptimizedRouteStep>;
  routeSteps: OptimizedRouteStep[];
  currentAisleId?: string | null;
  selectedAisleId?: string | null;
  /** mode guidé : les rayons sans article sont estompés */
  dimEmpty: boolean;
  highlighted?: Set<string> | null;
  pathD: string;
  onSelect?: (aisleId: string) => void;
}

/** Plan du magasin (SVG pur, sans état) : sol, murs, entrées, rayons, tracé, étapes. */
export const StoreMapSvg: React.FC<StoreMapSvgProps> = ({
  viewBox = `0 0 ${STORE_W} ${STORE_H}`,
  stepByAisleId,
  routeSteps,
  currentAisleId,
  selectedAisleId,
  dimEmpty,
  highlighted,
  pathD,
  onSelect,
}) => {
  const current = currentAisleId ? STORE_AISLES.find((a) => a.id === currentAisleId) : undefined;
  const currentStep = current ? stepByAisleId.get(current.id) : undefined;

  return (
    <svg viewBox={viewBox} className="w-full h-full block select-none" preserveAspectRatio="xMidYMid meet">
      <defs>
        <pattern id="floorGrid" width="30" height="30" patternUnits="userSpaceOnUse">
          <rect width="30" height="30" fill="#0b1019" />
          <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#141d2e" strokeWidth="1" />
        </pattern>
        <pattern id="wallHatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="10" height="10" fill="#334155" />
          <line x1="0" y1="0" x2="0" y2="10" stroke="#475569" strokeWidth="4" />
        </pattern>
        <filter id="routeGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* extérieur + sol */}
      <rect width={STORE_W} height={STORE_H} fill="#05070d" />
      <polygon points={STORE_FLOOR_POLYGON} fill="url(#floorGrid)" />

      {/* murs */}
      <g>
        {STORE_WALLS.map((w, i) => (
          <rect key={i} x={w.x} y={w.y} width={w.w} height={w.h} fill="url(#wallHatch)" stroke="#64748b" strokeWidth="1.5" />
        ))}
      </g>

      {/* entrée principale + porte */}
      {STORE_MARKERS.map((m) => (
        <g key={m.id} pointerEvents="none">
          <rect
            x={m.x}
            y={m.y}
            width={m.w}
            height={m.h}
            rx="6"
            fill={m.kind === 'entrance' ? '#1d4ed8' : 'none'}
            stroke="#60a5fa"
            strokeWidth="2.5"
            strokeDasharray={m.kind === 'door' ? '8 6' : undefined}
          />
          <text
            x={m.x + m.w / 2}
            y={m.y + m.h / 2}
            fill={m.kind === 'entrance' ? '#ffffff' : '#93c5fd'}
            fontSize="13"
            fontWeight="800"
            letterSpacing="0.5"
            textAnchor="middle"
            dominantBaseline="central"
          >
            {m.kind === 'entrance' ? '▲ ENTRÉE' : 'PORTE'}
          </text>
        </g>
      ))}

      {/* rayons */}
      {STORE_AISLES.map((aisle) => {
        const step = stepByAisleId.get(aisle.id);
        const hasItems = !!step && step.items.length > 0;
        const done = hasItems && step.allCompleted;
        const isSelected = selectedAisleId === aisle.id;
        const isCurrent = currentAisleId === aisle.id && !done;
        const dimmed = dimEmpty && !hasItems && !isSelected;
        const isHit = highlighted ? highlighted.has(aisle.id) : false;
        const vertical = aisle.height > aisle.width * 1.25;
        const cx = aisle.x + aisle.width / 2;
        const cy = aisle.y + aisle.height / 2;
        const label = `${aisle.emoji} ${aisle.shortLabel}`;
        const room = (vertical ? aisle.height : aisle.width) - 14;
        const crossRoom = (vertical ? aisle.width : aisle.height) - 6;
        const fontSize = Math.min(24, room / (label.length * 0.62), crossRoom * 0.7);
        const showText = fontSize >= 12.5;

        return (
          <g
            key={aisle.id}
            onClick={onSelect ? () => onSelect(aisle.id) : undefined}
            className={onSelect ? 'cursor-pointer' : undefined}
            opacity={dimmed && !isHit ? 0.38 : 1}
          >
            {(isSelected || isHit || isCurrent) && (
              <rect
                x={aisle.x - 5}
                y={aisle.y - 5}
                width={aisle.width + 10}
                height={aisle.height + 10}
                rx={10}
                fill="none"
                stroke={isSelected ? '#ffffff' : '#34d399'}
                strokeWidth="3"
                className={isSelected ? '' : 'animate-pulse'}
              />
            )}
            <rect
              x={aisle.x}
              y={aisle.y}
              width={aisle.width}
              height={aisle.height}
              rx={7}
              fill={aisle.accent}
              fillOpacity={dimmed ? 0.07 : done ? 0.12 : 0.3}
              stroke={aisle.accent}
              strokeOpacity={dimmed ? 0.4 : 0.95}
              strokeWidth="2"
            />
            {showText ? (
              <text
                x={cx}
                y={cy}
                transform={vertical ? `rotate(-90 ${cx} ${cy})` : undefined}
                fill={dimmed ? '#64748b' : '#f8fafc'}
                fontSize={fontSize}
                fontWeight="700"
                textAnchor="middle"
                dominantBaseline="central"
                pointerEvents="none"
              >
                {label}
              </text>
            ) : (
              <text x={cx} y={cy} fontSize="22" textAnchor="middle" dominantBaseline="central" pointerEvents="none">
                {aisle.emoji}
              </text>
            )}
          </g>
        );
      })}

      {/* tracé dans les allées */}
      {pathD && (
        <g pointerEvents="none">
          <path d={pathD} fill="none" stroke="#059669" strokeWidth="13" opacity="0.35" strokeLinejoin="round" strokeLinecap="round" filter="url(#routeGlow)" />
          <path
            d={pathD}
            fill="none"
            stroke="#34d399"
            strokeWidth="5"
            strokeDasharray="14 12"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="animate-route-flow"
          />
        </g>
      )}

      {/* pastilles d'étapes (dans l'allée, devant le rayon) */}
      {routeSteps.map((step) => {
        const isCur = currentAisleId === step.aisle.id && !step.allCompleted;
        return (
          <g key={step.aisle.id} transform={`translate(${step.aisle.waypoint.x}, ${step.aisle.waypoint.y})`} pointerEvents="none">
            {isCur && <circle r="26" fill="#10b981" opacity="0.3" className="animate-ping" />}
            <circle r="16" fill={step.allCompleted ? '#10b981' : '#090d16'} stroke={step.allCompleted ? '#a7f3d0' : '#34d399'} strokeWidth="3" />
            <text fill={step.allCompleted ? '#052e16' : '#6ee7b7'} fontSize="17" fontWeight="900" textAnchor="middle" dominantBaseline="central">
              {step.allCompleted ? '✓' : step.stepNumber}
            </text>
          </g>
        );
      })}

      {/* caddie sur l'étape en cours */}
      {current && currentStep && !currentStep.allCompleted && (
        <g transform={`translate(${current.waypoint.x}, ${current.waypoint.y - 42})`} className="animate-bounce" pointerEvents="none">
          <rect x="-19" y="-19" width="38" height="38" rx="12" fill="#10b981" stroke="#fff" strokeWidth="2.5" />
          <text fontSize="21" textAnchor="middle" dominantBaseline="central">
            🛒
          </text>
        </g>
      )}
    </svg>
  );
};
