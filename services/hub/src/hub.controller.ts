import { Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { type AuthUser, CurrentUser } from '@tunako/nest';
import type { Request, Response } from 'express';
import { LiveBus } from './live';
import { type Hit, type InboxItem, type Links, Queries } from './queries';

@Controller()
export class HubController {
  constructor(
    private readonly queries: Queries,
    private readonly live: LiveBus,
  ) {}

  @Get('links')
  links(@CurrentUser() user: AuthUser, @Query('urn') urn: string): Promise<Links> {
    return this.queries.links(user.id, urn ?? '');
  }

  @Get('search')
  search(@CurrentUser() user: AuthUser, @Query('q') q: string): Promise<Hit[]> {
    return this.queries.search(user.id, q ?? '');
  }

  @Get('inbox')
  inbox(@CurrentUser() user: AuthUser): Promise<InboxItem[]> {
    return this.queries.inbox(user.id);
  }

  @Post('inbox/read')
  @HttpCode(204)
  markRead(@CurrentUser() user: AuthUser): Promise<void> {
    return this.queries.markInboxRead(user.id);
  }

  /** Server-Sent Events. The response is written by hand, so Nest must not end it. */
  @Get('live')
  stream(@CurrentUser() user: AuthUser, @Req() req: Request, @Res() res: Response): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // nginx must not buffer the stream
    });
    res.write(': connected\n\n');
    const leave = this.live.join(
      user,
      (chunk) => res.write(chunk),
      () => res.end(),
    );
    req.on('close', leave);
  }
}
