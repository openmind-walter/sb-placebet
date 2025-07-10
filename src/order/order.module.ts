import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { LoggerService } from 'src/common/logger.service';
import { BookmakerfancyService } from './services/bookmaker.fancy.service';
import { CacheModule } from 'src/cache/cache.module';
import { PlacebetService } from './services/placebet.service';
import { PLacebetNotficationService } from './services/placebet.notfication.service';
import { BoxBetService } from './services/box.bet.service';


@Module({
  providers: [
    LoggerService,
    PLacebetNotficationService,
    BookmakerfancyService,
    PlacebetService,
    BoxBetService
  ],
  imports: [
    HttpModule,
    CacheModule,
  ]
})
export class OrderModule { }
