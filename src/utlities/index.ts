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

export  function extractBfStreamStatusValues(snapshot: Record<string, any>): any[] {
  return Object.entries(snapshot)
    .filter(([key]) => key.startsWith("bf_"))
    .map(([, value]) => value);
}


export enum MarketStaus {
    OPEN = "OPEN",
    BALL_RUNNING = "BALL_RUNNING",
    CLOSED = "CLOSED",
    SUSPENDED = "SUSPENDED",
    REMOVED = "REMOVED"
}



const ReverseMarketStatusMap: Record<number, MarketStaus> = {
    1: MarketStaus.BALL_RUNNING,
    2: MarketStaus.OPEN,
    3: MarketStaus.SUSPENDED,
    4: MarketStaus.CLOSED
};

export function getMarketUpdateStatus(status: number): MarketStaus {
    const statusValue = ReverseMarketStatusMap[status];
    if (!statusValue) {
        return MarketStaus.OPEN
    }
    return statusValue;
}
