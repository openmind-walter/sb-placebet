import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { LoggerService } from 'src/common';
import axios from 'axios';
import { BettingType, Placebet, SIDE } from 'src/models/placeBet';
import { BookmakerMarket } from 'src/models/bookmaker';
import { CacheService } from 'src/cache/cache.service';
import configuration from 'src/configuration';
import { CachedKeys } from 'src/common/cachedKeys';
import { FancyMarket, } from 'src/models';
import { generateGUID, isUpdatedWithinLast5Minutes } from 'src/utlities';

const { dragonflyClient, sbHashKey, autoBfbetDelay, sbetDelay } = configuration;
@Injectable()
export class OrderService implements OnModuleInit, OnModuleDestroy {
    private pool: Pool;
    private client: PoolClient;
    private reconnectDelay = 5000; // ms

    constructor(private logger: LoggerService, private readonly cacheService: CacheService) { }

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
                        this.logger.info(`DB SB place bet notification received: ${msg?.payload}`, OrderService.name);
                        try {
                            const payloadObject = JSON.parse(msg?.payload) as Placebet;

                            if (payloadObject.BETTING_TYPE === BettingType.FANCY) {
                                await this.updateFancyPlaceOrder(payloadObject);
                            } else if (payloadObject.BETTING_TYPE === BettingType.BOOKMAKER) {
                                await this.updateBookMakerPlaceOrder(payloadObject);
                            } else {
                                this.logger.error(`Unhandled bet type: ${JSON.stringify(payloadObject)}`, OrderService.name);
                            }
                        } catch (error) {
                            this.logger.error(`Error processing notification: ${error.message}`, OrderService.name);
                        }
                    });
                });

                this.client.on('end', () => {
                    this.logger.error('PostgreSQL client connection ended. Exiting...', OrderService.name);
                    process.exit(1);
                });

                this.client.on('error', (err) => {
                    this.logger.error(`PostgreSQL client error: ${err.message}. Exiting...`, OrderService.name);
                    process.exit(1);
                });

                break;

            } catch (err) {
                attempt++;
                this.logger.error(`Failed to connect to PostgreSQL (attempt ${attempt}/${maxRetries}): ${err.message}`, OrderService.name);
                if (attempt >= maxRetries) {
                    this.logger.error('Exceeded maximum retry attempts. Exiting process.', OrderService.name);
                    process.exit(1);
                }
                await new Promise(res => setTimeout(res, this.reconnectDelay));
            }
        }
    }

    async onModuleDestroy() {
        if (this.client) await this.client.release();
        if (this.pool) await this.pool.end();
        this.logger.info('Disconnected from PostgreSQL', OrderService.name);
    }


    private async updateBookMakerPlaceOrder(placebet: Placebet) {
        try {
            const field = CachedKeys.getBookMakerHashField(placebet.EVENT_ID, placebet.SERVICE_ID, placebet.PROVIDER_ID);
            const marketHash = await this.cacheService.hGet(dragonflyClient, sbHashKey, field)
            if (!marketHash) return await this.updatePlaceBetError(placebet.ID, "bookmaker market not found.");
            const market = JSON.parse(marketHash) as BookmakerMarket;
            if (!isUpdatedWithinLast5Minutes(market.updatedAt))
                return await this.updatePlaceBetError(placebet.ID, "bookmaker  market has not been updated within 5 minutes.");

            const selection = market.runners.find(runner => runner.selectionId == placebet.SELECTION_ID);
            if (!selection) return await this.updatePlaceBetError(placebet.ID, "bookmaker market selection not found.");
            // if (market.betAllow == 0) return await this.updatePlaceBetError(placebet.ID, "bookmaker place bet bet not allowed ");


            const minBet = market?.minBet;
            const maxBet = market?.maxBet;

            if (minBet != null && minBet > 0 && placebet?.SIZE < minBet) {
                return await this.updatePlaceBetError(
                    placebet.ID,
                    `Bet size ${placebet.SIZE} is below the minimum required: ${minBet}.`
                );
            }

            if (maxBet != null && maxBet > 0 && placebet?.SIZE > maxBet) {
                return await this.updatePlaceBetError(
                    placebet.ID,
                    `Bet size ${placebet.SIZE} exceeds the maximum allowed: ${maxBet}.`
                );
            }


            // if (market.status != BookmakerStaus.OPEN) return await this.updatePlaceBetError(placebet.ID, `boomaker market not active ${market.status} `);
            // if (selection.status != BookmakerRunnerStaus.ACTIVE)
            //     return await this.updatePlaceBetError(placebet.ID, `bookmaker market selection not active, selection status: ${selection.status} `);

            const price = placebet.PRICE;

            if (placebet.SIDE == SIDE.BACK) {
                const validBackPrices = Array.isArray(selection.backPrice) ? selection.backPrice : [selection.backPrice];
                if (!validBackPrices.includes(price)) {
                    return await this.updatePlaceBetError(placebet.ID, "Odds have changed.");
                }
            }

            if (placebet.SIDE == SIDE.LAY) {
                const validLayPrices = Array.isArray(selection.layPrice) ? selection.layPrice : [selection.layPrice];
                if (!validLayPrices.includes(price)) {
                    return await this.updatePlaceBetError(placebet.ID, "Odds have changed.");
                }
            }

            const delay = market?.providerId == "0" ? autoBfbetDelay : sbetDelay;
            await new Promise(resolve => setTimeout(resolve, delay));
            return await this.updatePlaceBetPennding(placebet.ID, placebet.PRICE, placebet.SIZE)
        } catch (error) {
            this.logger.error(`book maker place bet  validation and  update : ${error}`, OrderService.name);
        }
    }
    private async updateFancyPlaceOrder(placebet: Placebet) {
        try {
            const field = CachedKeys.getFancyHashField(placebet.EVENT_ID, placebet.SERVICE_ID, placebet.PROVIDER_ID);
            const marketHash = await this.cacheService.hGet(dragonflyClient, sbHashKey, field);
            if (!marketHash)
                return await this.updatePlaceBetError(placebet.ID, "Fancy market not found.");

            const market = JSON.parse(marketHash) as FancyMarket;
            if (!isUpdatedWithinLast5Minutes(market.updatedAt))
                return await this.updatePlaceBetError(placebet.ID, "fancy market has not been updated within 5 minutes.");

            const selection = market.runners.find(runner => runner.selectionId == placebet.SELECTION_ID);
            if (!selection)
                return await this.updatePlaceBetError(placebet.ID, "The Fancy market is closed");

            // if (selection.betAllow == 0) {
            //     await this.updatePlaceBetError(placebet.ID, "Betting is not allowed.");
            //     return;
            // }
            if (placebet?.SIZE < selection?.minBetSize) {
                return await this.updatePlaceBetError(placebet.ID, `Bet size ${placebet.SIZE} is below the minimum required: ${selection?.minBetSize}`);

            }

            if (placebet?.SIZE > selection?.maxBetSize) {
                return await this.updatePlaceBetError(placebet.ID, `Selection bet size ${placebet.SIZE} exceeds the maximum allowed: ${selection?.maxBetSize}.`);
            }


            // if (selection.status == FancyRunnerStaus.ACTIVE)
            //     return await this.updatePlaceBetError(placebet.ID, `fancy market selection not active, it is on ${selection.status} `);
            if (placebet.SIDE == SIDE.BACK) {
                const match = selection.priceYes == placebet.PRICE
                if (!match)
                    return await this.updatePlaceBetError(
                        placebet.ID,
                        `Odds have changed.`
                    );
            } else if (placebet.SIDE == SIDE.LAY) {
                const match = selection.priceNo == placebet.PRICE
                if (!match)
                    return await this.updatePlaceBetError(placebet.ID,
                        `Odds have changed.`)
            }
            await new Promise(resolve => setTimeout(resolve, sbetDelay));
            return await this.updatePlaceBetPennding(placebet.ID, placebet.PRICE, placebet.SIZE)
        }
        catch (error) {
            this.logger.error(`fancy place bet  validation and  update : ${error}`, OrderService.name);
        }
    }


    private async updatePlaceBetPennding(ID, PRICE_MATCHED, SIZE_MATCHED) {
        try {
            const BF_BET_ID = generateGUID();
            const respose = (await axios.post(`${process.env.API_SERVER_URL}/v1/api/sb_placebet/status/update_pending`,
                { ID, BF_BET_ID, PRICE_MATCHED, SIZE_MATCHED }))?.data;
            this.logger.info(`update place bet to pennding, place bet id: ${ID} response , ${respose?.result}`, OrderService.name);
            return respose;
        } catch (error) {
            this.logger.error(`Error update place bet to pennding , place bet id :${ID}, ${error.message}`, OrderService.name);
        }
    }


    private async updatePlaceBetError(ID, MESSAGE) {
        try {
            this.logger.error(`${ID}, ${MESSAGE}`, OrderService.name);
            const respose = (await axios.post(`${process.env.API_SERVER_URL}/v1/api/sb_placebet/status/update_error`,
                { ID, MESSAGE }))?.data;
            this.logger.info(` on update place Bet Error response of place bet id: ${ID} response, ${respose?.result}`, OrderService.name);
            return respose;
        } catch (error) {
            this.logger.error(`Error on update placeBet error of place bet id :${ID}, ${error.message}`, OrderService.name);
        }
    }
}







