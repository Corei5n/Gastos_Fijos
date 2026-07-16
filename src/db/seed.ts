import type { Category, AppSettings } from '../types';

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'housing', name: 'Vivienda', icon: '🏠', color: '#9bb7d4', createdAt: Date.now() },
  { id: 'services', name: 'Servicios', icon: '⚡', color: '#f2c38a', createdAt: Date.now() },
  { id: 'food', name: 'Alimentación', icon: '🛒', color: '#9fd3b0', createdAt: Date.now() },
  { id: 'transport', name: 'Transporte', icon: '🚗', color: '#d6b0f2', createdAt: Date.now() },
  { id: 'subscriptions', name: 'Suscripciones', icon: '📺', color: '#f0a7a7', createdAt: Date.now() },
  { id: 'health', name: 'Salud', icon: '🏥', color: '#9cd4dd', createdAt: Date.now() },
  { id: 'education', name: 'Educación', icon: '🎓', color: '#f3d68a', createdAt: Date.now() },
  { id: 'debts', name: 'Deudas', icon: '💳', color: '#c7a7d6', createdAt: Date.now() },
  { id: 'entertainment', name: 'Entretenimiento', icon: '🎮', color: '#f1b4c4', createdAt: Date.now() },
  { id: 'other', name: 'Otros', icon: '📦', color: '#b9c2cd', createdAt: Date.now() }
];

export function createDefaultSettings(): AppSettings {
  return {
    id: 'app',
    currency: 'MXN',
    locale: 'es-MX',
    theme: 'light',
    version: '1.0.0',
    lastSeenUpdate: null
  };
}
