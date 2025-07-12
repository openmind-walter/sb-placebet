import { Injectable } from '@nestjs/common';
import { LoggerService } from 'src/common/logger.service';
import {  Placebet, SIDE } from 'src/models/placeBet';
import { BookmakerMarket } from 'src/models/bookmaker';
import { CacheService } from 'src/cache/cache.service';
import configuration from 'src/configuration';
import { CachedKeys } from 'src/common/cachedKeys';
import { BookmakerRunnerStaus, FancyMarket, FancyRunnerStaus, } from 'src/models';
import { PlacebetService } from './placebet.service';


const { dragonflyClient, sbHashKey, autoBfbetDelay, sbetDelay, mnHashKey } = configuration;
@Injectable()
export class BookmakerfancyService   {

    constructor(private logger: LoggerService, private readonly cacheService: CacheService, private placebetService:PlacebetService  ) { 
    }

  
        async updateBookMakerPlaceOrder(placebet: Placebet) {
        try {
            const marketHash = await this.getBookmakerFromCache(placebet.EVENT_ID, placebet.SERVICE_ID, placebet.PROVIDER_ID, placebet.MARKET_ID);
            if (!marketHash) {
               this.logger.error(`bookmaker market not found from Cache, place bet id: ${placebet.ID} ,event id: ${placebet.EVENT_ID} , provider is ${placebet.PROVIDER_ID} `, BookmakerfancyService.name);
                return await this.placebetService.updatePlaceBetError(placebet.ID, "bookmaker market not active.");
            }

            const market = JSON.parse(marketHash) as BookmakerMarket;
            const selection = market.runners.find(runner => runner.selectionId == placebet.SELECTION_ID);
            if (!selection) return await this.placebetService.updatePlaceBetError(placebet.ID, "bookmaker market selection not found.");

            if (selection.status == BookmakerRunnerStaus.SUSPENDED) {
                await this.placebetService.updatePlaceBetError(placebet.ID, "The Bookmaker market is suspended");
                return;
            }


            const minBet = market?.minBet;
            const maxBet = market?.maxBet;

            if (minBet != null && minBet > 0 && placebet?.SIZE < minBet) {
                return await this.placebetService.updatePlaceBetError(
                    placebet.ID,
                    `Bet size ${placebet.SIZE} is below the minimum required: ${minBet}.`
                );
            }

            if (maxBet != null && maxBet > 0 && placebet?.SIZE > maxBet) {
                return await this.placebetService.updatePlaceBetError(
                    placebet.ID,
                    `Bet size ${placebet.SIZE} exceeds the maximum allowed: ${maxBet}.`
                );
            }


            const price = placebet.PRICE;

            if (placebet.SIDE == SIDE.BACK) {
                const validBackPrices = Array.isArray(selection.backPrice) ? selection.backPrice : [selection.backPrice];
                if (!validBackPrices.includes(price)) {
                    return await this.placebetService.updatePlaceBetError(placebet.ID, "Odds have changed.");
                }
            }

            if (placebet.SIDE == SIDE.LAY) {
                const validLayPrices = Array.isArray(selection.layPrice) ? selection.layPrice : [selection.layPrice];
                if (!validLayPrices.includes(price)) {
                    return await this.placebetService.updatePlaceBetError(placebet.ID, "Odds have changed.");
                }
            }

            const delay = market?.providerId == "0" ? autoBfbetDelay : sbetDelay;
            await new Promise(resolve => setTimeout(resolve, delay));
            return await this.placebetService.updatePlaceBetPennding(placebet.ID, placebet.PRICE, placebet.SIZE)
        } catch (error) {
           this.logger.error(`book maker place bet  validation and  update : ${error}`, BookmakerfancyService.name);
        }
    }

    private async getBookmakerFromCache(EVENT_ID: string, SERVICE_ID: string, PROVIDER_ID: string, MARKET_ID: string) {
        try {
            const field = CachedKeys.getBookMakerHashField(EVENT_ID, SERVICE_ID, PROVIDER_ID, MARKET_ID);
            const key = PROVIDER_ID == '4' ? mnHashKey : sbHashKey;
            const marketHash = await this.cacheService.hGet(dragonflyClient, key, field);
            return marketHash;
        } catch (error) {
           this.logger.error(`error on get bookmaker from Cache : ${error}`, BookmakerfancyService.name);
        }

    }

     async updateFancyPlaceOrder(placebet: Placebet) {
        try {
            const marketHash = await this.getFancyFromCache(placebet.EVENT_ID, placebet.SERVICE_ID, placebet.PROVIDER_ID);
            if (!marketHash) {
               this.logger.error(`fancy market not found from Cache, place bet id: ${placebet.ID} ,event id: ${placebet.EVENT_ID} , service is ${placebet.SERVICE_ID} `, BookmakerfancyService.name);
                return await this.placebetService.updatePlaceBetError(placebet.ID, "Fancy market not active.");
            }

            const market = JSON.parse(marketHash) as FancyMarket;


            const selection = market.runners.find(runner => runner.selectionId == placebet.SELECTION_ID);
            if (!selection)
                return await this.placebetService.updatePlaceBetError(placebet.ID, "The Fancy market is closed");

            if (selection.status == FancyRunnerStaus.SUSPENDED) {
                await this.placebetService.updatePlaceBetError(placebet.ID, "The Fancy market is suspended");
                return;
            }
            if (placebet?.SIZE < selection?.minBetSize) {
                return await this.placebetService.updatePlaceBetError(placebet.ID, `Bet size ${placebet.SIZE} is below the minimum required: ${selection?.minBetSize}`);

            }

            if (placebet?.SIZE > selection?.maxBetSize) {
                return await this.placebetService.updatePlaceBetError(placebet.ID, `Selection bet size ${placebet.SIZE} exceeds the maximum allowed: ${selection?.maxBetSize}.`);
            }

            if (placebet.SIDE == SIDE.BACK) {
                const match = selection.priceYes == placebet.PRICE
                if (!match)
                    return await this.placebetService.updatePlaceBetError(
                        placebet.ID,
                        `Odds have changed.`
                    );
            } else if (placebet.SIDE == SIDE.LAY) {
                const match = selection.priceNo == placebet.PRICE
                if (!match)
                    return await this.placebetService.updatePlaceBetError(placebet.ID,
                        `Odds have changed.`)
            }
            await new Promise(resolve => setTimeout(resolve, sbetDelay));
            return await this.placebetService.updatePlaceBetPennding(placebet.ID, placebet.PRICE, placebet.SIZE)
        }
        catch (error) {
           this.logger.error(`fancy place bet  validation and  update : ${error}`, BookmakerfancyService.name);
        }
    }


    private async getFancyFromCache(EVENT_ID: string, SERVICE_ID, PROVIDER_ID) {
        try {
            const field = CachedKeys.getFancyHashField(EVENT_ID, SERVICE_ID, PROVIDER_ID);
            const marketHash = await this.cacheService.hGet(dragonflyClient, sbHashKey, field);
            return marketHash;
        } catch (error) {
           this.logger.error(`error  on get fancy from cache: ${error}`, BookmakerfancyService.name);
        }
    }


}







