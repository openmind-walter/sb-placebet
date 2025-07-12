import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { LoggerService } from 'src/common';
import { BettingType, Placebet } from 'src/models/placeBet';
import { BookmakerfancyService } from './bookmaker.fancy.service';
import { BoxBetService } from './box.bet.service';


@Injectable()
export class PLacebetNotficationService implements OnModuleInit, OnModuleDestroy {
  private pool: Pool;
  private client: PoolClient;
  private reconnectDelay = 5000; // ms

  constructor(private logger: LoggerService, private bookmakerfancyService: BookmakerfancyService,
    private boxBetService: BoxBetService
  ) { }

  async onModuleInit() {
    await this.connectToPostgres();
  }

  private queue: any[] = [];
  private isProcessing = false;
  private readonly maxConcurrency = 5;
  private activeWorkers = 0;

  private async connectToPostgres() {
    const maxRetries = 50;
    const retryDelay = this.reconnectDelay || 5000;
    let attempt = 0;

    this.pool = new Pool({
      connectionString: process.env.POSTGRES_URL,
      max: 1,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });

    while (attempt < maxRetries) {
      try {
        this.client = await this.pool.connect();
        this.logger.info('Connected to PostgreSQL', PLacebetNotficationService.name);

        await this.client.query('LISTEN sb_placebet');
        await this.client.query('LISTEN bf_box_placebet');

        this.client.on('notification', (msg) => {
          if (!msg?.payload) return;

          this.queue.push(msg);
          this.processQueue();
        });

        this.client.on('end', () => {
          this.logger.error('PostgreSQL client connection ended unexpectedly.', PLacebetNotficationService.name);
          process.exit(1);
        });

        this.client.on('error', (err) => {
          this.logger.error(`PostgreSQL client error: ${err.message}`, PLacebetNotficationService.name);
          process.exit(1);
        });

        break;

      } catch (err) {
        attempt++;
        this.logger.error(`PostgreSQL connection attempt ${attempt}/${maxRetries} failed: ${err.message}`, PLacebetNotficationService.name);

        if (attempt >= maxRetries) {
          this.logger.error('Exceeded maximum retry attempts. Exiting process.', PLacebetNotficationService.name);
          process.exit(1);
        }

        await new Promise((res) => setTimeout(res, retryDelay));
      }
    }
  }

  private async processQueue() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    while (this.queue.length > 0 && this.activeWorkers < this.maxConcurrency) {
      const msg = this.queue.shift();
      this.activeWorkers++;

      this.handleNotification(msg)
        .catch((err) => {
          this.logger.error(`Error processing notification: ${err.message}`, PLacebetNotficationService.name);
        })
        .finally(() => {
          this.activeWorkers--;
          this.processQueue();
        });
    }

    this.isProcessing = false;
  }

  private async handleNotification(msg: any) {
    this.logger.info(`Notification received: ${msg.channel} - ${msg.payload}`, PLacebetNotficationService.name);
    const payloadObject = JSON.parse(msg.payload) as Placebet;

    switch (msg.channel) {
      case 'sb_placebet':
        if (payloadObject.BETTING_TYPE === BettingType.FANCY) {
          await this.bookmakerfancyService.updateFancyPlaceOrder(payloadObject);
        } else if (payloadObject.BETTING_TYPE === BettingType.BOOKMAKER) {
          await this.bookmakerfancyService.updateBookMakerPlaceOrder(payloadObject);
        } else {
          this.logger.error(`Unhandled bet type: ${JSON.stringify(payloadObject)}`, PLacebetNotficationService.name);
        }
        break;

      case 'bf_box_placebet':
        await this.boxBetService.updateBfBoxBetPlaceOrder(payloadObject);
        break;

      default:
        this.logger.error(`Unhandled notification channel: ${msg.channel}`, PLacebetNotficationService.name);
    }
  }


  async onModuleDestroy() {
    if (this.client) await this.client.release();
    if (this.pool) await this.pool.end();
    this.logger.info('Disconnected from PostgreSQL', PLacebetNotficationService.name);
  }



}







