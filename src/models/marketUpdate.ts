export interface MarketUpdate {
    id: string
    st: number
    bd: number
    c: boolean
    ipl: boolean
    nw: number
    nr: number
    nar: number
    lmt: number
    tm: number
    cm: boolean
    rv: boolean
    ts: number
    r: MarketUpdateRunner[]
    tv?: number
}

export interface MarketUpdateRunner  {
    id: number
    h: number
    st: number
    lpt: number
    af: number
    tm: number
    rd: string
    ex: {
        abp: number[]
        abs: number[]
        alp: number[]
        als: number[]
        hc?:number 
    }
}



  