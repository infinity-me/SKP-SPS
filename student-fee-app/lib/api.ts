import axios from 'axios';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

const api = axios.create({ baseURL: API_URL });

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('suite_token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401 && typeof window !== 'undefined') {
      localStorage.removeItem('suite_token');
      localStorage.removeItem('suite_user');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

/* ───── AUTH ───── */
export const authService = {
  login: async (email: string, password: string, role?: string) => {
    const res = await api.post('/auth/login', { email, password, role });
    if (res.data?.token) {
      localStorage.setItem('suite_token', res.data.token);
      localStorage.setItem('suite_user', JSON.stringify(res.data.user));
    }
    return res.data;
  },
  logout: () => {
    localStorage.removeItem('suite_token');
    localStorage.removeItem('suite_user');
    window.location.href = '/login';
  },
  getUser: () => {
    if (typeof window === 'undefined') return null;
    try { return JSON.parse(localStorage.getItem('suite_user') || 'null'); } catch { return null; }
  },
  isLoggedIn: () => typeof window !== 'undefined' && !!localStorage.getItem('suite_token'),
  getToken: () => (typeof window !== 'undefined' ? localStorage.getItem('suite_token') : null),
};

/* ───── STUDENTS ───── */
export const studentService = {
  getAll: () => api.get('/students'),
  getById: (id: number) => api.get(`/students/${id}`),
  create: (data: any) => api.post('/students', data),
  update: (id: number, data: any) => api.put(`/students/${id}`, data),
  delete: (id: number) => api.delete(`/students/${id}`),
};

/* ───── FEES ───── */
export const feeService = {
  getAll: () => api.get('/fees'),
  getForStudent: (studentId: number) => api.get(`/fees?studentId=${studentId}`),
  create: (data: any) => api.post('/fees', data),
  update: (id: number, data: any) => api.put(`/fees/${id}`, data),
  delete: (id: number) => api.delete(`/fees/${id}`),
  generate: (month: string, year: number) => api.post('/fees/generate', { month, year }),
  pay: (feeId: number) => api.post(`/fees/pay/${feeId}`),
  lookup: (admissionNo: string) => api.get(`/fees/lookup/${admissionNo}`),
};

/* ───── FEE STRUCTURE ───── */
export const feeStructureService = {
  getAll: () => api.get('/fee-structure'),
  create: (data: any) => api.post('/fee-structure', data),
  update: (id: number, data: any) => api.put(`/fee-structure/${id}`, data),
  delete: (id: number) => api.delete(`/fee-structure/${id}`),
};

/* ───── RESULTS ───── */
export const resultService = {
  getAll: (params?: { studentId?: number; term?: string }) => {
    const qs = new URLSearchParams();
    if (params?.studentId) qs.set('studentId', String(params.studentId));
    if (params?.term) qs.set('term', params.term);
    return api.get(`/results?${qs.toString()}`);
  },
  create: (data: any) => api.post('/results', data),
  update: (id: number, data: any) => api.put(`/results/${id}`, data),
  delete: (id: number) => api.delete(`/results/${id}`),
};

/* ───── TEACHERS ───── */
export const teacherService = {
  getAll: () => api.get('/teachers'),
  create: (data: any) => api.post('/teachers', data),
  update: (id: number, data: any) => api.put(`/teachers/${id}`, data),
  delete: (id: number) => api.delete(`/teachers/${id}`),
};

/* ───── ADMISSIONS ───── */
export const admissionService = {
  getAll: (status?: string) => api.get(`/admission${status && status !== 'all' ? `?status=${status}` : ''}`),
  updateStatus: (id: number, data: { status: string; adminNotes?: string }) => api.put(`/admission/${id}`, data),
  remove: (id: number) => api.delete(`/admission/${id}`),
};

/* ───── ATTENDANCE ───── */
export const attendanceService = {
  getForStudent: (studentId: number) => api.get(`/attendance?studentId=${studentId}`),
  mark: (data: any) => api.post('/attendance', data),
  markBulk: (records: Array<{ studentId: number; date: string; status: string; period?: number }>) =>
    api.post('/attendance/bulk', { records }),
};

/* ───── IMPORT (uses same API baseURL — no double /api/api!) ───── */
export const importService = {
  downloadTemplate: () => api.get('/import/template', { responseType: 'blob' }),
  dryRun: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post('/import/students?dryRun=true', fd);
  },
  commit: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post('/import/students?confirmWrite=true', fd);
  },
};

/* ───── SYSTEM SETTINGS (read-only projection for headers/printables) ───── */
export const systemSettingsService = {
  get: () => api.get('/system-settings'),
};

/* ───── ANALYTICS ───── */
export const analyticsService = {
  getStats: () => api.get('/analytics'),
};

/* ───── CALENDAR ───── */
export const calendarService = {
  getAll: () => api.get('/calendar'),
  create: (data: any) => api.post('/calendar', data),
  update: (id: number, data: any) => api.put(`/calendar/${id}`, data),
  delete: (id: number) => api.delete(`/calendar/${id}`),
};

/* ───── CIRCULARS ───── */
export const circularService = {
  getAll: () => api.get('/circulars'),
  create: (data: any) => api.post('/circulars', data),
  update: (id: number, data: any) => api.put(`/circulars/${id}`, data),
  delete: (id: number) => api.delete(`/circulars/${id}`),
};

/* ───── NOTICES ───── */
export const noticeService = {
  getAll: () => api.get('/notices/all'),
  create: (data: any) => api.post('/notices', data),
  update: (id: number, data: any) => api.put(`/notices/${id}`, data),
  remove: (id: number) => api.delete(`/notices/${id}`),
};

/* ───── TEACHER APPLICATIONS ───── */
export const teacherApplicationService = {
  getAll: () => api.get('/teacher-application'),
  update: (id: number, data: any) => api.put(`/teacher-application/${id}`, data),
};

export default api;
