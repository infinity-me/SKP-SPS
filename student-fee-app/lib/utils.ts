'use client';

import { useState, useEffect } from 'react';
import { authService } from './api';

export function useAuth() {
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const u = authService.getUser();
    setUser(u);
    setLoading(false);
  }, []);

  return { user, loading, isLoggedIn: !!user };
}

export function cn(...classes: (string | undefined | false | null)[]): string {
  return classes.filter(Boolean).join(' ');
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 0
  }).format(amount);
}

export function formatDate(date: string | Date): string {
  return new Date(date).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric'
  });
}

export function getInitials(name: string): string {
  return name?.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase() || '?';
}

export function grade(marks: number, total: number) {
  const pct = (marks / total) * 100;
  if (pct >= 91) return { g: 'A+', color: '#10b981', bg: '#ecfdf5' };
  if (pct >= 81) return { g: 'A', color: '#22c55e', bg: '#f0fdf4' };
  if (pct >= 71) return { g: 'B+', color: '#3b82f6', bg: '#eff6ff' };
  if (pct >= 61) return { g: 'B', color: '#6366f1', bg: '#eef2ff' };
  if (pct >= 51) return { g: 'C', color: '#f59e0b', bg: '#fffbeb' };
  if (pct >= 33) return { g: 'D', color: '#f97316', bg: '#fff7ed' };
  return { g: 'F', color: '#ef4444', bg: '#fef2f2' };
}

export const CLASSES = ['Nursery','LKG','UKG','Class I','Class II','Class III','Class IV','Class V','Class VI','Class VII','Class VIII','Class IX','Class X','Class XI','Class XII'];
export const SECTIONS = ['A','B','C','D','E'];
export const MONTHS = ['April','May','June','July','August','September','October','November','December','January','February','March'];
export const TERMS = ['Term 1 (Apr–Sep)','Term 2 (Oct–Mar)','Annual Exam','Half Yearly','Pre-Board','Unit Test 1','Unit Test 2'];
export const SUBJECTS = ['Mathematics','Science','English','Hindi','Social Science','Physics','Chemistry','Biology','Computer Science','Sanskrit','Physical Education','Art','Economics','Accountancy','Business Studies','Geography','History','Political Science'];
export const FEE_TYPES = ['Monthly Tuition','Admission Fee','Annual Fee','Exam Fee','Transport Fee','Library Fee','Lab Fee','Sports Fee','Hostel Fee','Uniform Fee','Book Fee','Activity Fee'];
export const RELIGIONS = ['Hindu','Muslim','Christian','Sikh','Buddhist','Jain','Other'];
export const CATEGORIES = ['General','OBC','SC','ST','EWS'];
