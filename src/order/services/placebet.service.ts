import { LoggerService } from 'src/common/logger.service';
import axios from 'axios';
import { generateGUID } from 'src/utlities';
import { Injectable } from '@nestjs/common';

@Injectable()
export class PlacebetService {

    constructor(private logger: LoggerService) { }

    async updatePlaceBetPennding(ID, PRICE_MATCHED, SIZE_MATCHED) {
        try {
            const BF_BET_ID = generateGUID(ID);
            const respose = (await axios.post(`${process.env.API_SERVER_URL}/v1/api/sb_placebet/status/update_pending`,
                { ID, BF_BET_ID, PRICE_MATCHED, SIZE_MATCHED }))?.data;
            this.logger.info(`update place bet to pennding, place bet id: ${ID} response , ${respose?.result}`, PlacebetService.name);
            return respose;
        } catch (error) {
           this.logger.error(`Error update place bet to pennding , place bet id :${ID}, ${error.message}`, PlacebetService.name);
        }
    }


    async updatePlaceBetError(ID, MESSAGE) {
        try {
           this.logger.error(`${ID}, ${MESSAGE}`, PlacebetService.name);
            const respose = (await axios.post(`${process.env.API_SERVER_URL}/v1/api/sb_placebet/status/update_error`,
                { ID, MESSAGE }))?.data;
            this.logger.info(` on update place Bet Error response of place bet id: ${ID} response, ${respose?.result}`, PlacebetService.name);
            return respose;
        } catch (error) {
           this.logger.error(`Error on update placeBet error of place bet id :${ID}, ${error.message}`, PlacebetService.name);
        }
    }
}







