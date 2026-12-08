'use client';

import React, { useState } from 'react';
import { CARD, SELECTION } from './card-styles';

interface CardBaseProps {
  children: React.ReactNode;
  isSelected?: boolean;
  colorStripe?: string | null;
  className?: string;
  style?: React.CSSProperties;
  onClick?: (e: React.MouseEvent) => void;
}

export default function CardBase({
  children,
  isSelected = false,
  colorStripe,
  className = '',
  style,
  onClick,
}: CardBaseProps) {
  const [isHovered, setIsHovered] = useState(false);

  const cardStyle: React.CSSProperties = {
    background: CARD.bg,
    border: `1px solid ${isSelected ? SELECTION.color : isHovered ? CARD.borderHover : CARD.border}`,
    borderRadius: CARD.radius,
    boxShadow: isSelected
      ? SELECTION.glow
      : isHovered
        ? CARD.shadowHover
        : CARD.shadow,
    overflow: 'hidden',
    transition: CARD.transition,
    ...style,
  };

  // Build the gradient for the color stripe.
  // If the color is a plain hex value, create a subtle gradient by using a lighter shade.
  function buildStripeGradient(color: string): string {
    if (color.startsWith('linear-gradient') || color.startsWith('radial-gradient')) {
      return color;
    }
    return `linear-gradient(135deg, ${color}, ${color}dd)`;
  }

  return (
    <div
      style={cardStyle}
      className={className}
      onClick={onClick}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {colorStripe && (
        <div
          style={{
            height: '3px',
            background: buildStripeGradient(colorStripe),
            width: '100%',
          }}
        />
      )}
      {children}
    </div>
  );
}
