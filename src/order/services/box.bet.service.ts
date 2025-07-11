import { Injectable } from '@nestjs/common';
import { LoggerService } from 'src/common/logger.service';
import * as http from 'http';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import { extractBfStreamStatusValues, getMarketUpdateStatus, MarketStaus } from 'src/utlities';
import { MarketUpdate } from 'src/models/marketUpdate';
import { Placebet, SIDE } from 'src/models/placeBet';
import { PlacebetService } from './placebet.service';



@Injectable()
export class BoxBetService {


    private axiosInstance: AxiosInstance;
    constructor(
        private logger: LoggerService,
        private configService: ConfigService,
        private placebetService: PlacebetService
    ) {
        this.axiosInstance = axios.create({
            httpAgent: new http.Agent({
                keepAlive: true
            }),
        });

    }



    async updateBfBoxBetPlaceOrder(placebet: Placebet) {
        try {
            const [marketStatus] = await this.getMarketStatusStream([placebet.MARKET_ID]) || [];

            if (!marketStatus) {
                this.logger.error(
                    `Market not found from market status API. Placebet ID: ${placebet.ID}, Event ID: ${placebet.EVENT_ID}, Market ID: ${placebet.MARKET_ID}`,
                    BoxBetService.name,
                );
                return this.placebetService.updatePlaceBetError(placebet.ID, "Market not active.");
            }

            const status = getMarketUpdateStatus(marketStatus.st);

            if (status == MarketStaus.SUSPENDED) {
                return this.placebetService.updatePlaceBetError(placebet.ID, "Market is Suspended.");
            }

            if (status == MarketStaus.CLOSED) {
                return this.placebetService.updatePlaceBetError(placebet.ID, "Market is Closed.");
            }

            const runner = marketStatus.r.find(
                (r) => r.id == placebet.SELECTION_ID && placebet?.HANDICAP == r.h,
            );
               const runnerCheck = marketStatus.r.find(
                (r) => r.id == placebet.SELECTION_ID 
            );

            if (!runner) {
                console.log( runnerCheck )
                this.logger.error(
                    `Market runner not found from market status API. Placebet ID: ${placebet.ID}, Event ID: ${placebet.EVENT_ID}, Selection ID: ${placebet.SELECTION_ID}, Market ID: ${placebet.MARKET_ID}`,
                    BoxBetService.name,
                );
                return this.placebetService.updatePlaceBetError(placebet.ID, "Market not active.");
            }

            const odds = placebet.SIDE == SIDE.BACK ? runner.ex.abp : runner.ex.alp;
            const oddMatched = odds.includes(placebet.PRICE);

            if (!oddMatched) {
                return await this.placebetService.updatePlaceBetError(placebet.ID, "Odds have changed.");
            }

            return await this.placebetService.updatePlaceBetPennding(placebet.ID, placebet.PRICE, placebet.SIZE)

        } catch (err) {
            this.logger.error(
                `Failed to update BF box bet: ${err.message}`,
                BoxBetService.name,
            );
        }
    }




    private async getMarketStatusStream(bfMarketIds: string[]) {
        try {
            const market_ids = bfMarketIds.map(m => `bf_${m}`).join(',');
            const body = {
                market_ids,
                return_snapshot: "Y",
                statuses: "2,3"
            }

            const url = `${this.configService.get('BF_FEED_URL')}/market/status`;
            const response = await this.axiosInstance.post(url, body);
            const res = (response.data?.snapshot ? extractBfStreamStatusValues(response.data?.snapshot) : []) as MarketUpdate[];
            return res;
        } catch (error) {
            this.logger.error(
                `get market status stream ${error}`,
                BoxBetService.name,
            );
            return []
        }
    }

}
