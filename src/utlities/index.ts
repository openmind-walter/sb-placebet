import { format } from 'date-fns';
import * as  crypto from "crypto";

export function formatToCustomDateString(date: Date): string {
  return format(date, 'MM/dd/yyyy, hh:mm:ss a');
}

export function isUpdatedWithinLast5Minutes(updatedAtDate: string): boolean {
  return true;
  const updatedAt = new Date(updatedAtDate);

  if (isNaN(updatedAt.getTime())) {
    console.error('Invalid date format in updatedAt');
    return false
  }

  const currentTime = new Date().getTime();
  const updatedTime = updatedAt.getTime();

  const differenceInMinutes = (currentTime - updatedTime) / (1000 * 60);

  return differenceInMinutes <= 5;
}



export function generateGUID(id: string | number): string {
  const timestamp = Date.now();
  const hashByte = crypto.createHash('sha256').update(String(id)).digest()[0];
  const randomBytes = crypto.randomBytes(2); 
  const randomNumbers = Array.from(randomBytes).map(b => b % 10).join('');
  const extra = hashByte % 10;
  return `${timestamp}${extra}${randomNumbers}`;
}