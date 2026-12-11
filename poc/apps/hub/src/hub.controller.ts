import { Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { type AuthUser, CurrentUser } from '@tunako-poc/server';
import { type Hit, type InboxItem, type Links, Queries } from './queries.service';

@Controller()
export class HubController {
  constructor(private readonly queries: Queries) {}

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
}
