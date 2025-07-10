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

    private async connectToPostgres() {
        const maxRetries = 5;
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
                await this.client.query('LISTEN sb_placebet');

                this.client.on('notification', async (msg) => {
                    setImmediate(async () => {
                        this.logger.info(`DB SB place bet notification received: ${msg?.payload}`, PLacebetNotficationService.name);
                        try {
                            const payloadObject = JSON.parse(msg?.payload) as Placebet;
                            if (payloadObject.SERVICE_ID == '1')
                                await this.boxBetService.updateBfBoxBetPlaceOrder(payloadObject);
                            else if (payloadObject.BETTING_TYPE === BettingType.FANCY) {
                                await this.bookmakerfancyService.updateFancyPlaceOrder(payloadObject);
                            } else if (payloadObject.BETTING_TYPE === BettingType.BOOKMAKER) {
                                await this.bookmakerfancyService.updateBookMakerPlaceOrder(payloadObject);
                            } else {
                                this.logger.error(`Unhandled bet type: ${JSON.stringify(payloadObject)}`, PLacebetNotficationService.name);
                            }
                        } catch (error) {
                            this.logger.error(`Error processing notification: ${error.message}`, PLacebetNotficationService.name);
                        }
                    });
                });

                this.client.on('end', () => {
                    this.logger.error('PostgreSQL client connection ended. Exiting...', PLacebetNotficationService.name);
                    process.exit(1);
                });

                this.client.on('error', (err) => {
                    this.logger.error(`PostgreSQL client error: ${err.message}. Exiting...`, PLacebetNotficationService.name);
                    process.exit(1);
                });

                break;

            } catch (err) {
                attempt++;
                this.logger.error(`Failed to connect to PostgreSQL (attempt ${attempt}/${maxRetries}): ${err.message}`, PLacebetNotficationService.name);
                if (attempt >= maxRetries) {
                    this.logger.error('Exceeded maximum retry attempts. Exiting process.', PLacebetNotficationService.name);
                    process.exit(1);
                }
                await new Promise(res => setTimeout(res, this.reconnectDelay));
            }
        }
    }

    async onModuleDestroy() {
        if (this.client) await this.client.release();
        if (this.pool) await this.pool.end();
        this.logger.info('Disconnected from PostgreSQL', PLacebetNotficationService.name);
    }



}







