import { HttpError } from './http.js';

const allowedProjects = new Set(['', 'UnderPure', 'QuickBite', 'Other']);
const allowedServices = new Set([
  'Web Development',
  'Web Applications',
  'Custom Software Development',
  'E-commerce',
  'UI/UX Design',
  'AI Automation',
  'AI Solutions',
]);

export function cleanText(value, multiline = false) {
  if (typeof value !== 'string') return '';
  let text = value.replace(/<[^>]*>/g, '').replace(/\0/g, '');
  text = multiline
    ? text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    : text.replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ');
  return text.trim();
}

function validateName(name, errors) {
  if ([...name].length < 2 || [...name].length > 120) {
    errors.name = 'Please enter your name (2–120 characters).';
  }
}

function validateEmail(email, errors) {
  if (email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }
}

export function validateReview(input) {
  const name = cleanText(input.name);
  const email = cleanText(input.email);
  const roleCompany = cleanText(input.role_company);
  const project = cleanText(input.project);
  const message = cleanText(input.message, true);
  const rating = Number(input.rating);
  const errors = {};

  validateName(name, errors);
  validateEmail(email, errors);
  if ([...roleCompany].length > 160) errors.role_company = 'Role or company must be 160 characters or fewer.';
  if (!allowedProjects.has(project)) errors.project = 'Please choose a valid project option.';
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = 'Please select a rating between 1 and 5.';
  if ([...message].length < 20 || [...message].length > 600) errors.message = 'Please write between 20 and 600 characters.';
  if (Object.keys(errors).length) throw new HttpError(422, 'Please review the highlighted fields.', errors);

  return { name, email, role_company: roleCompany || null, project: project || null, rating, message };
}

export function validateContact(input, configuredServices) {
  const name = cleanText(input.name);
  const email = cleanText(input.email);
  const service = cleanText(input.service);
  const message = cleanText(input.message, true);
  const errors = {};

  validateName(name, errors);
  validateEmail(email, errors);
  const validServices = Array.isArray(configuredServices)
    ? new Set(configuredServices.map((item) => cleanText(item)).filter(Boolean))
    : allowedServices;
  if (!validServices.has(service)) errors.service = 'Please choose a service from the list.';
  if ([...message].length < 10 || [...message].length > 2000) errors.message = 'Please enter a message between 10 and 2000 characters.';
  if (Object.keys(errors).length) throw new HttpError(422, 'Please review the highlighted fields.', errors);

  return { name, email, service, message };
}
