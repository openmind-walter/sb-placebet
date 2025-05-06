import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import configuration from 'src/configuration';

@Injectable()
export class CacheService implements OnModuleDestroy {

  private clients: { [name: string]: Redis } = {};
  private readonly pendingHGetRequests = new Map<string, Promise<string | null>>();

  constructor() {
    this.initializeClient(configuration.dragonflyClient, process.env.DRAGONFLY_URL);
  }

  private initializeClient(clientName: string, url: string) {
    try {
      const client = new Redis(url);
      client.on('error', (err) => {
        console.error(`Cache client ${clientName} URL:${url} encountered an error:`, err);
      });
      this.clients[clientName] = client;
    } catch (err) {
      console.error(`Failed to initialize Cache client ${clientName} URL:${url}`, err);
    }
  }

  async get(client: string, key: string): Promise<string | null> {
    const redis = this.getClient(client);
    return redis ? await redis.get(key) : null;
  }

  async set(client: string, key: string, seconds: number, value: string): Promise<string | null> {
    const redis = this.getClient(client);
    return redis ? await redis.setex(key, seconds, value) : null;
  }





  async subscribe(client: string, channel: string, handler: (message: string) => void): Promise<void> {
    const redis = this.getClient(client);
    if (redis) {
      await redis.subscribe(channel);
      redis.on('message', (subChannel, message) => {
        if (subChannel === channel) {
          handler(message);
        }
      });
    }
  }

  private getClient(clientName: string): Redis {
    return this.clients[clientName];
  }

  async hGet(client: string, key: string, field: string): Promise<string | null> {
    const cacheKey = `${client}::${key}::${field}`;

    // Reuse ongoing request if exists
    if (this.pendingHGetRequests.has(cacheKey)) {
      return this.pendingHGetRequests.get(cacheKey);
    }

    const requestPromise = (async () => {
      const redis = this.getClient(client);
      if (!redis) return null;

      try {
        return await redis.hget(key, field);
      } catch (error) {
        console.error(`Error in hGet for ${cacheKey}:`, error);
        this.pendingHGetRequests.delete(cacheKey);
      } finally {
        this.pendingHGetRequests.delete(cacheKey);
      }
    })();

    this.pendingHGetRequests.set(cacheKey, requestPromise);
    return requestPromise;
  }

  async onModuleDestroy() {
    for (const client of Object.values(this.clients)) {
      await client.quit();
    }
  }

}
